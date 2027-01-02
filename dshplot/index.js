/**
 * DSHPlot LTS —— 在 DSH 插件里起一个只监听本机回环的 WebPlotDigitizer 服务。
 *
 * 直接复用工作区中构建好的 WebPlotDigitizer（AGPL-3.0）自带的 server.js：
 * 它零依赖，原生支持 projects 目录、Save to Server 写入与项目列表。
 * 独立端口（默认 18080）避免受 DSH 自身登录认证影响，也无需另起进程。
 */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = 'dshplot';
// DSH 的 webServer 服务就绪后再 apply，才能注册 /dshplot/config；
// 缺这个声明时 apply 阶段 ctx.get('webServer') 为空，按钮取不到启动地址。
export const inject = ['webServer'];

const HOST = '127.0.0.1';
const DEFAULT_PORT = 18080;
const PACKAGE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WP_DIR = path.resolve(PACKAGE_DIR, '..', 'WebPlotDigitizer');
const DEFAULT_PROJECTS_DIR = path.resolve(PACKAGE_DIR, '..', 'projects');

function resolvePort(value) {
  const port = Number(value);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT;
}

export function apply(ctx, config = {}) {
  const wpDir =
    typeof config.wpDir === 'string' && config.wpDir.trim() !== ''
      ? path.resolve(config.wpDir)
      : DEFAULT_WP_DIR;
  const projectsDir =
    typeof config.projectsDir === 'string' && config.projectsDir.trim() !== ''
      ? path.resolve(config.projectsDir)
      : DEFAULT_PROJECTS_DIR;
  const allowProjectWrites = config.allowProjectWrites !== false;
  const port = resolvePort(config.port);

  const serverFile = path.join(wpDir, 'server.js');
  if (!existsSync(serverFile) || !existsSync(path.join(wpDir, 'index.html'))) {
    console.warn(`[dshplot] 跳过启动：WebPlotDigitizer 不存在或尚未构建（${wpDir}）`);
    return;
  }

  let wp;
  try {
    const req = createRequire(import.meta.url);
    // When the plugin is reloaded/toggled inside a running DSH process, make
    // sure server.js is read again instead of reusing the old require cache.
    try {
      delete req.cache[req.resolve(serverFile)];
    } catch {
      // ignore a missing cache entry
    }
    wp = req(serverFile);
  } catch (error) {
    console.warn(`[dshplot] 加载 WebPlotDigitizer server.js 失败：${error instanceof Error ? error.message : error}`);
    return;
  }
  if (!wp || typeof wp.createServer !== 'function') {
    console.warn('[dshplot] WebPlotDigitizer server.js 未导出 createServer，跳过启动');
    return;
  }

  ctx.effect(() => {
    const server = wp.createServer({
      port,
      host: HOST,
      projectsDir,
      allowProjectWrites,
      open: false,
      writeIndex: false,
    });
    const onError = (error) => {
      console.warn(
        `[dshplot] WebPlotDigitizer 服务器启动失败（${error.code ?? 'error'}）：${error.message}`,
      );
    };
    server.on('error', onError);
    server.listen(port, HOST, () => {
      console.log(`[dshplot] WebPlotDigitizer: http://${HOST}:${port}/  projects: ${projectsDir}`);
    });
    return () => {
      server.off('error', onError);
      if (server.listening) {
        server.close();
        server.closeAllConnections?.();
      }
    };
  }, 'dshplot: WebPlotDigitizer server');

  // DSH 的界面与 WPD 服务不在同一端口，桌面版页面还运行在 dsh-app:// 下，
  // 相对地址不会被当作 HTTP 路由。这里通过 DSH 自己的 HTTP 服务提供启动页
  // 的绝对地址，按钮取到后再打开，端口始终跟随本插件实际配置。
  const webServer = ctx.get('webServer');
  if (webServer && typeof webServer.register === 'function') {
    ctx.effect(
      () =>
        webServer.register({
          kind: 'exact',
          path: '/dshplot/config',
          auth: 'anonymous',
          handler(_req, res) {
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
            });
            res.end(JSON.stringify({ startUrl: `http://${HOST}:${port}/dshplot-start/` }));
          },
        }),
      'dshplot: start page URL',
    );
  } else {
    console.warn('[dshplot] webServer 服务不可用，无法注册 /dshplot/config');
  }
}
