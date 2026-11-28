import * as T from "three";

export function nearestPartContact(
  camera: T.PerspectiveCamera,
  meshes: readonly T.Mesh[],
  aim: T.Vector2,
  owns: (mesh: T.Mesh, a: number, b: number, c: number) => boolean,
) {
  const vertices = [new T.Vector3(), new T.Vector3(), new T.Vector3()] as const;
  const screen = new T.Triangle();
  const surface = new T.Triangle(...vertices);
  const projected = [screen.a, screen.b, screen.c] as const;
  const depth = new T.Vector3();
  const closest = new T.Vector3();
  const barycentric = new T.Vector3();
  const centre = new T.Vector3(aim.x * camera.aspect, aim.y, 0);
  const view = new T.Vector3();
  const eye = camera.getWorldPosition(new T.Vector3());
  const normal = new T.Vector3();
  let best = Infinity;
  let contact: { world: T.Vector3; normal: T.Vector3 } | undefined;
  for (const mesh of meshes) {
    const index = mesh.geometry.index;
    const position = mesh.geometry.getAttribute("position");
    for (let i = 0; i + 2 < (index?.count ?? position.count); i += 3) {
      const a = index?.getX(i) ?? i;
      const b = index?.getX(i + 1) ?? i + 1;
      const c = index?.getX(i + 2) ?? i + 2;
      if (!owns(mesh, a, b, c)) continue;
      for (const [j, world] of vertices.entries()) {
        world.fromBufferAttribute(position, [a, b, c][j] ?? a).applyMatrix4(mesh.matrixWorld);
        depth.setComponent(j, -view.copy(world).applyMatrix4(camera.matrixWorldInverse).z);
        const point = projected[j];
        if (point) {
          point.copy(world).project(camera).setZ(0);
          point.x *= camera.aspect;
        }
      }
      if (Math.min(depth.x, depth.y, depth.z) <= 0) continue;
      if (surface.getNormal(normal).dot(view.subVectors(eye, surface.a)) <= 0) continue;
      screen.closestPointToPoint(centre, closest);
      const distance = closest.distanceToSquared(centre);
      if (distance >= best || !screen.getBarycoord(closest, barycentric)) continue;
      barycentric.divide(depth);
      const total = barycentric.x + barycentric.y + barycentric.z;
      if (!(total > 0)) continue;
      contact = {
        world: new T.Vector3(),
        normal: normal.clone(),
      };
      for (const [j, vertex] of vertices.entries())
        contact.world.addScaledVector(vertex, barycentric.getComponent(j) / total);
      best = distance;
    }
  }
  return contact;
}
