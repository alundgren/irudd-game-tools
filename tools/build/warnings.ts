import { build as viteBuild, createLogger, type Plugin } from "vite-plus";

export function buildWarnings(): Plugin {
  return {
    name: "irudd-build-warnings",
    apply: "build",
    enforce: "pre",
    config(config) {
      const logger = createLogger(config.logLevel);
      const fail = (message: string): never => {
        throw new Error(message);
      };
      logger.warn = fail;
      logger.warnOnce = fail;
      return { customLogger: logger };
    },
    onLog(level, log) {
      if (level !== "warn") return;
      if (
        log.code === "MODULE_LEVEL_DIRECTIVE" &&
        log.message.includes('The semantics of the module level directive "use client" in ') &&
        /(?:^|[/\\])node_modules[/\\]@ui-sdk[/\\][^/\\]+[/\\]/.test(log.id ?? "")
      )
        return false;
      this.error(log);
    },
  };
}

export function build(config: NonNullable<Parameters<typeof viteBuild>[0]>) {
  return viteBuild({ ...config, plugins: [config.plugins, buildWarnings()] });
}
