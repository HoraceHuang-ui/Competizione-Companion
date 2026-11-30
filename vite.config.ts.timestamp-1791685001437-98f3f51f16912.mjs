// vite.config.ts
import fs from "node:fs";
import { defineConfig } from "file:///E:/WebStorm_prj/Competizione-Companion/node_modules/.pnpm/vite@5.4.21_@types+node@24._961142a546fd622d617d6736f29dc310/node_modules/vite/dist/node/index.js";
import vue from "file:///E:/WebStorm_prj/Competizione-Companion/node_modules/.pnpm/@vitejs+plugin-vue@5.2.4_vi_e88ae0036e953b83d6d85798bfc54bab/node_modules/@vitejs/plugin-vue/dist/index.mjs";
import electron from "file:///E:/WebStorm_prj/Competizione-Companion/node_modules/.pnpm/vite-plugin-electron@0.28.8_6e9e5393ea9c4ccc34d07117698adaaa/node_modules/vite-plugin-electron/dist/simple.mjs";

// package.json
var package_default = {
  name: "competizione_companion",
  version: "2.0.0Alpha1",
  productName: "Competizione Companion",
  main: "dist-electron/main/index.js",
  description: "A free companion app for Assetto Corsa Competizione.",
  author: "HoraceHYY <horacehuang17@gmail.com>",
  license: "MIT",
  private: true,
  keywords: [
    "electron",
    "rollup",
    "vite",
    "vue3",
    "vue"
  ],
  debug: {
    env: {
      VITE_DEV_SERVER_URL: "http://127.0.0.1:3344/"
    }
  },
  type: "module",
  scripts: {
    dev: "vite",
    build: "vite build && node native/build-shm-reader.cjs && node native/build-hook.cjs && electron-builder",
    preview: "vite preview",
    "build:hook": "node native/build-hook.cjs",
    "build:reader": "node native/build-shm-reader.cjs"
  },
  devDependencies: {
    "@vitejs/plugin-vue": "^5.0.4",
    electron: "^29.1.1",
    "electron-builder": "^24.13.3",
    eslint: "^9.32.0",
    "pinia-plugin-persistedstate": "^3.2.1",
    prettier: "^3.6.2",
    typescript: "^5.4.2",
    "unplugin-vue-components": "^28.8.0",
    vite: "^5.1.5",
    "vite-plugin-electron": "^0.28.4",
    "vite-plugin-electron-renderer": "^0.14.5",
    vue: "^3.4.21",
    "vue-tsc": "^2.0.6"
  },
  dependencies: {
    "@mdui/icons": "^1.0.3",
    "@tailwindcss/vite": "^4.1.11",
    ajv: "^8.17.1",
    "ajv-formats": "^3.0.1",
    "ajv-keywords": "^5.1.0",
    axios: "^1.11.0",
    "brotli-compress": "^1.3.3",
    jszip: "^3.10.1",
    marked: "^16.1.2",
    mdui: "^2.1.4",
    pinia: "^2.3.1",
    sass: "^1.89.2",
    tailwindcss: "^4.1.11",
    "vue-color": "^3.3.1",
    "vue-i18n": "^11.1.11",
    "vue-router": "^4.5.1"
  },
  "web-types": [
    "./node_modules/mdui/web-types.zh-cn.json"
  ]
};

// vite.config.ts
import Components from "file:///E:/WebStorm_prj/Competizione-Companion/node_modules/.pnpm/unplugin-vue-components@28._a8d5b65edd7c953c50ea8ec0fcb9829d/node_modules/unplugin-vue-components/dist/vite.js";
import tailwindcss from "file:///E:/WebStorm_prj/Competizione-Companion/node_modules/.pnpm/@tailwindcss+vite@4.1.17_vi_7721290092cac26a554ec93e027456bf/node_modules/@tailwindcss/vite/dist/index.mjs";
import path from "node:path";
var __vite_injected_original_dirname = "E:\\WebStorm_prj\\Competizione-Companion";
var vite_config_default = defineConfig(({ command }) => {
  fs.rmSync("dist-electron", { recursive: true, force: true });
  const isServe = command === "serve";
  const isBuild = command === "build";
  const sourcemap = isServe || !!process.env.VSCODE_DEBUG;
  return {
    plugins: [
      Components(),
      tailwindcss(),
      vue({
        template: {
          compilerOptions: {
            // 所有以 mdui- 开头的标签名都是 mdui 组件
            isCustomElement: (tag) => tag.startsWith("mdui-")
          }
        }
      }),
      electron({
        main: {
          // Shortcut of `build.lib.entry`
          entry: "electron/main/index.ts",
          onstart({ startup }) {
            if (process.env.VSCODE_DEBUG) {
              console.log(
                /* For `.vscode/.debug.script.mjs` */
                "[startup] Electron App"
              );
            } else {
              startup();
            }
          },
          vite: {
            build: {
              sourcemap,
              minify: isBuild,
              outDir: "dist-electron/main",
              rollupOptions: {
                // Some third-party Node.js libraries may not be built correctly by Vite, especially `C/C++` addons,
                // we can use `external` to exclude them to ensure they work correctly.
                // Others need to put them in `dependencies` to ensure they are collected into `app.asar` after the app is built.
                // Of course, this is not absolute, just this way is relatively simple. :)
                external: Object.keys(
                  "dependencies" in package_default ? package_default.dependencies : {}
                )
              }
            }
          }
        },
        preload: {
          // Shortcut of `build.rollupOptions.input`.
          // Preload scripts may contain Web assets, so use the `build.rollupOptions.input` instead `build.lib.entry`.
          input: "electron/preload/index.ts",
          vite: {
            build: {
              sourcemap: sourcemap ? "inline" : void 0,
              // #332
              minify: isBuild,
              outDir: "dist-electron/preload",
              rollupOptions: {
                external: Object.keys(
                  "dependencies" in package_default ? package_default.dependencies : {}
                )
              }
            }
          }
        },
        // Ployfill the Electron and Node.js API for Renderer process.
        // If you want use Node.js in Renderer process, the `nodeIntegration` needs to be enabled in the Main process.
        // See 👉 https://github.com/electron-vite/vite-plugin-electron-renderer
        renderer: {}
      })
    ],
    server: process.env.VSCODE_DEBUG && (() => {
      const url = new URL(package_default.debug.env.VITE_DEV_SERVER_URL);
      return {
        host: url.hostname,
        port: +url.port
      };
    })(),
    clearScreen: false,
    resolve: {
      alias: {
        "@": path.resolve(__vite_injected_original_dirname, "./src")
      }
    }
  };
});
export {
  vite_config_default as default
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsidml0ZS5jb25maWcudHMiLCAicGFja2FnZS5qc29uIl0sCiAgInNvdXJjZXNDb250ZW50IjogWyJjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZGlybmFtZSA9IFwiRTpcXFxcV2ViU3Rvcm1fcHJqXFxcXENvbXBldGl6aW9uZS1Db21wYW5pb25cIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZmlsZW5hbWUgPSBcIkU6XFxcXFdlYlN0b3JtX3ByalxcXFxDb21wZXRpemlvbmUtQ29tcGFuaW9uXFxcXHZpdGUuY29uZmlnLnRzXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ltcG9ydF9tZXRhX3VybCA9IFwiZmlsZTovLy9FOi9XZWJTdG9ybV9wcmovQ29tcGV0aXppb25lLUNvbXBhbmlvbi92aXRlLmNvbmZpZy50c1wiO2ltcG9ydCBmcyBmcm9tICdub2RlOmZzJ1xyXG5pbXBvcnQgeyBkZWZpbmVDb25maWcgfSBmcm9tICd2aXRlJ1xyXG5pbXBvcnQgdnVlIGZyb20gJ0B2aXRlanMvcGx1Z2luLXZ1ZSdcclxuaW1wb3J0IGVsZWN0cm9uIGZyb20gJ3ZpdGUtcGx1Z2luLWVsZWN0cm9uL3NpbXBsZSdcclxuaW1wb3J0IHBrZyBmcm9tICcuL3BhY2thZ2UuanNvbidcclxuaW1wb3J0IENvbXBvbmVudHMgZnJvbSAndW5wbHVnaW4tdnVlLWNvbXBvbmVudHMvdml0ZSdcclxuaW1wb3J0IHRhaWx3aW5kY3NzIGZyb20gJ0B0YWlsd2luZGNzcy92aXRlJ1xyXG5pbXBvcnQgcGF0aCBmcm9tICdub2RlOnBhdGgnXHJcblxyXG4vLyBodHRwczovL3ZpdGVqcy5kZXYvY29uZmlnL1xyXG5leHBvcnQgZGVmYXVsdCBkZWZpbmVDb25maWcoKHsgY29tbWFuZCB9KSA9PiB7XHJcbiAgZnMucm1TeW5jKCdkaXN0LWVsZWN0cm9uJywgeyByZWN1cnNpdmU6IHRydWUsIGZvcmNlOiB0cnVlIH0pXHJcblxyXG4gIGNvbnN0IGlzU2VydmUgPSBjb21tYW5kID09PSAnc2VydmUnXHJcbiAgY29uc3QgaXNCdWlsZCA9IGNvbW1hbmQgPT09ICdidWlsZCdcclxuICBjb25zdCBzb3VyY2VtYXAgPSBpc1NlcnZlIHx8ICEhcHJvY2Vzcy5lbnYuVlNDT0RFX0RFQlVHXHJcbiAgcmV0dXJuIHtcclxuICAgIHBsdWdpbnM6IFtcclxuICAgICAgQ29tcG9uZW50cygpLFxyXG4gICAgICB0YWlsd2luZGNzcygpLFxyXG4gICAgICB2dWUoe1xyXG4gICAgICAgIHRlbXBsYXRlOiB7XHJcbiAgICAgICAgICBjb21waWxlck9wdGlvbnM6IHtcclxuICAgICAgICAgICAgLy8gXHU2MjQwXHU2NzA5XHU0RUU1IG1kdWktIFx1NUYwMFx1NTkzNFx1NzY4NFx1NjgwN1x1N0I3RVx1NTQwRFx1OTBGRFx1NjYyRiBtZHVpIFx1N0VDNFx1NEVGNlxyXG4gICAgICAgICAgICBpc0N1c3RvbUVsZW1lbnQ6IHRhZyA9PiB0YWcuc3RhcnRzV2l0aCgnbWR1aS0nKSxcclxuICAgICAgICAgIH0sXHJcbiAgICAgICAgfSxcclxuICAgICAgfSksXHJcbiAgICAgIGVsZWN0cm9uKHtcclxuICAgICAgICBtYWluOiB7XHJcbiAgICAgICAgICAvLyBTaG9ydGN1dCBvZiBgYnVpbGQubGliLmVudHJ5YFxyXG4gICAgICAgICAgZW50cnk6ICdlbGVjdHJvbi9tYWluL2luZGV4LnRzJyxcclxuICAgICAgICAgIG9uc3RhcnQoeyBzdGFydHVwIH0pIHtcclxuICAgICAgICAgICAgaWYgKHByb2Nlc3MuZW52LlZTQ09ERV9ERUJVRykge1xyXG4gICAgICAgICAgICAgIGNvbnNvbGUubG9nKFxyXG4gICAgICAgICAgICAgICAgLyogRm9yIGAudnNjb2RlLy5kZWJ1Zy5zY3JpcHQubWpzYCAqLyAnW3N0YXJ0dXBdIEVsZWN0cm9uIEFwcCcsXHJcbiAgICAgICAgICAgICAgKVxyXG4gICAgICAgICAgICB9IGVsc2Uge1xyXG4gICAgICAgICAgICAgIHN0YXJ0dXAoKVxyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICB9LFxyXG4gICAgICAgICAgdml0ZToge1xyXG4gICAgICAgICAgICBidWlsZDoge1xyXG4gICAgICAgICAgICAgIHNvdXJjZW1hcCxcclxuICAgICAgICAgICAgICBtaW5pZnk6IGlzQnVpbGQsXHJcbiAgICAgICAgICAgICAgb3V0RGlyOiAnZGlzdC1lbGVjdHJvbi9tYWluJyxcclxuICAgICAgICAgICAgICByb2xsdXBPcHRpb25zOiB7XHJcbiAgICAgICAgICAgICAgICAvLyBTb21lIHRoaXJkLXBhcnR5IE5vZGUuanMgbGlicmFyaWVzIG1heSBub3QgYmUgYnVpbHQgY29ycmVjdGx5IGJ5IFZpdGUsIGVzcGVjaWFsbHkgYEMvQysrYCBhZGRvbnMsXHJcbiAgICAgICAgICAgICAgICAvLyB3ZSBjYW4gdXNlIGBleHRlcm5hbGAgdG8gZXhjbHVkZSB0aGVtIHRvIGVuc3VyZSB0aGV5IHdvcmsgY29ycmVjdGx5LlxyXG4gICAgICAgICAgICAgICAgLy8gT3RoZXJzIG5lZWQgdG8gcHV0IHRoZW0gaW4gYGRlcGVuZGVuY2llc2AgdG8gZW5zdXJlIHRoZXkgYXJlIGNvbGxlY3RlZCBpbnRvIGBhcHAuYXNhcmAgYWZ0ZXIgdGhlIGFwcCBpcyBidWlsdC5cclxuICAgICAgICAgICAgICAgIC8vIE9mIGNvdXJzZSwgdGhpcyBpcyBub3QgYWJzb2x1dGUsIGp1c3QgdGhpcyB3YXkgaXMgcmVsYXRpdmVseSBzaW1wbGUuIDopXHJcbiAgICAgICAgICAgICAgICBleHRlcm5hbDogT2JqZWN0LmtleXMoXHJcbiAgICAgICAgICAgICAgICAgICdkZXBlbmRlbmNpZXMnIGluIHBrZyA/IHBrZy5kZXBlbmRlbmNpZXMgOiB7fSxcclxuICAgICAgICAgICAgICAgICksXHJcbiAgICAgICAgICAgICAgfSxcclxuICAgICAgICAgICAgfSxcclxuICAgICAgICAgIH0sXHJcbiAgICAgICAgfSxcclxuICAgICAgICBwcmVsb2FkOiB7XHJcbiAgICAgICAgICAvLyBTaG9ydGN1dCBvZiBgYnVpbGQucm9sbHVwT3B0aW9ucy5pbnB1dGAuXHJcbiAgICAgICAgICAvLyBQcmVsb2FkIHNjcmlwdHMgbWF5IGNvbnRhaW4gV2ViIGFzc2V0cywgc28gdXNlIHRoZSBgYnVpbGQucm9sbHVwT3B0aW9ucy5pbnB1dGAgaW5zdGVhZCBgYnVpbGQubGliLmVudHJ5YC5cclxuICAgICAgICAgIGlucHV0OiAnZWxlY3Ryb24vcHJlbG9hZC9pbmRleC50cycsXHJcbiAgICAgICAgICB2aXRlOiB7XHJcbiAgICAgICAgICAgIGJ1aWxkOiB7XHJcbiAgICAgICAgICAgICAgc291cmNlbWFwOiBzb3VyY2VtYXAgPyAnaW5saW5lJyA6IHVuZGVmaW5lZCwgLy8gIzMzMlxyXG4gICAgICAgICAgICAgIG1pbmlmeTogaXNCdWlsZCxcclxuICAgICAgICAgICAgICBvdXREaXI6ICdkaXN0LWVsZWN0cm9uL3ByZWxvYWQnLFxyXG4gICAgICAgICAgICAgIHJvbGx1cE9wdGlvbnM6IHtcclxuICAgICAgICAgICAgICAgIGV4dGVybmFsOiBPYmplY3Qua2V5cyhcclxuICAgICAgICAgICAgICAgICAgJ2RlcGVuZGVuY2llcycgaW4gcGtnID8gcGtnLmRlcGVuZGVuY2llcyA6IHt9LFxyXG4gICAgICAgICAgICAgICAgKSxcclxuICAgICAgICAgICAgICB9LFxyXG4gICAgICAgICAgICB9LFxyXG4gICAgICAgICAgfSxcclxuICAgICAgICB9LFxyXG4gICAgICAgIC8vIFBsb3lmaWxsIHRoZSBFbGVjdHJvbiBhbmQgTm9kZS5qcyBBUEkgZm9yIFJlbmRlcmVyIHByb2Nlc3MuXHJcbiAgICAgICAgLy8gSWYgeW91IHdhbnQgdXNlIE5vZGUuanMgaW4gUmVuZGVyZXIgcHJvY2VzcywgdGhlIGBub2RlSW50ZWdyYXRpb25gIG5lZWRzIHRvIGJlIGVuYWJsZWQgaW4gdGhlIE1haW4gcHJvY2Vzcy5cclxuICAgICAgICAvLyBTZWUgXHVEODNEXHVEQzQ5IGh0dHBzOi8vZ2l0aHViLmNvbS9lbGVjdHJvbi12aXRlL3ZpdGUtcGx1Z2luLWVsZWN0cm9uLXJlbmRlcmVyXHJcbiAgICAgICAgcmVuZGVyZXI6IHt9LFxyXG4gICAgICB9KSxcclxuICAgIF0sXHJcbiAgICBzZXJ2ZXI6XHJcbiAgICAgIHByb2Nlc3MuZW52LlZTQ09ERV9ERUJVRyAmJlxyXG4gICAgICAoKCkgPT4ge1xyXG4gICAgICAgIGNvbnN0IHVybCA9IG5ldyBVUkwocGtnLmRlYnVnLmVudi5WSVRFX0RFVl9TRVJWRVJfVVJMKVxyXG4gICAgICAgIHJldHVybiB7XHJcbiAgICAgICAgICBob3N0OiB1cmwuaG9zdG5hbWUsXHJcbiAgICAgICAgICBwb3J0OiArdXJsLnBvcnQsXHJcbiAgICAgICAgfVxyXG4gICAgICB9KSgpLFxyXG4gICAgY2xlYXJTY3JlZW46IGZhbHNlLFxyXG4gICAgcmVzb2x2ZToge1xyXG4gICAgICBhbGlhczoge1xyXG4gICAgICAgICdAJzogcGF0aC5yZXNvbHZlKF9fZGlybmFtZSwgJy4vc3JjJyksXHJcbiAgICAgIH0sXHJcbiAgICB9LFxyXG4gIH1cclxufSlcclxuIiwgIntcclxuICBcIm5hbWVcIjogXCJjb21wZXRpemlvbmVfY29tcGFuaW9uXCIsXHJcbiAgXCJ2ZXJzaW9uXCI6IFwiMi4wLjBBbHBoYTFcIixcclxuICBcInByb2R1Y3ROYW1lXCI6IFwiQ29tcGV0aXppb25lIENvbXBhbmlvblwiLFxyXG4gIFwibWFpblwiOiBcImRpc3QtZWxlY3Ryb24vbWFpbi9pbmRleC5qc1wiLFxyXG4gIFwiZGVzY3JpcHRpb25cIjogXCJBIGZyZWUgY29tcGFuaW9uIGFwcCBmb3IgQXNzZXR0byBDb3JzYSBDb21wZXRpemlvbmUuXCIsXHJcbiAgXCJhdXRob3JcIjogXCJIb3JhY2VIWVkgPGhvcmFjZWh1YW5nMTdAZ21haWwuY29tPlwiLFxyXG4gIFwibGljZW5zZVwiOiBcIk1JVFwiLFxyXG4gIFwicHJpdmF0ZVwiOiB0cnVlLFxyXG4gIFwia2V5d29yZHNcIjogW1xyXG4gICAgXCJlbGVjdHJvblwiLFxyXG4gICAgXCJyb2xsdXBcIixcclxuICAgIFwidml0ZVwiLFxyXG4gICAgXCJ2dWUzXCIsXHJcbiAgICBcInZ1ZVwiXHJcbiAgXSxcclxuICBcImRlYnVnXCI6IHtcclxuICAgIFwiZW52XCI6IHtcclxuICAgICAgXCJWSVRFX0RFVl9TRVJWRVJfVVJMXCI6IFwiaHR0cDovLzEyNy4wLjAuMTozMzQ0L1wiXHJcbiAgICB9XHJcbiAgfSxcclxuICBcInR5cGVcIjogXCJtb2R1bGVcIixcclxuICBcInNjcmlwdHNcIjoge1xyXG4gICAgXCJkZXZcIjogXCJ2aXRlXCIsXHJcbiAgICBcImJ1aWxkXCI6IFwidml0ZSBidWlsZCAmJiBub2RlIG5hdGl2ZS9idWlsZC1zaG0tcmVhZGVyLmNqcyAmJiBub2RlIG5hdGl2ZS9idWlsZC1ob29rLmNqcyAmJiBlbGVjdHJvbi1idWlsZGVyXCIsXHJcbiAgICBcInByZXZpZXdcIjogXCJ2aXRlIHByZXZpZXdcIixcclxuICAgIFwiYnVpbGQ6aG9va1wiOiBcIm5vZGUgbmF0aXZlL2J1aWxkLWhvb2suY2pzXCIsXHJcbiAgICBcImJ1aWxkOnJlYWRlclwiOiBcIm5vZGUgbmF0aXZlL2J1aWxkLXNobS1yZWFkZXIuY2pzXCJcclxuICB9LFxyXG4gIFwiZGV2RGVwZW5kZW5jaWVzXCI6IHtcclxuICAgIFwiQHZpdGVqcy9wbHVnaW4tdnVlXCI6IFwiXjUuMC40XCIsXHJcbiAgICBcImVsZWN0cm9uXCI6IFwiXjI5LjEuMVwiLFxyXG4gICAgXCJlbGVjdHJvbi1idWlsZGVyXCI6IFwiXjI0LjEzLjNcIixcclxuICAgIFwiZXNsaW50XCI6IFwiXjkuMzIuMFwiLFxyXG4gICAgXCJwaW5pYS1wbHVnaW4tcGVyc2lzdGVkc3RhdGVcIjogXCJeMy4yLjFcIixcclxuICAgIFwicHJldHRpZXJcIjogXCJeMy42LjJcIixcclxuICAgIFwidHlwZXNjcmlwdFwiOiBcIl41LjQuMlwiLFxyXG4gICAgXCJ1bnBsdWdpbi12dWUtY29tcG9uZW50c1wiOiBcIl4yOC44LjBcIixcclxuICAgIFwidml0ZVwiOiBcIl41LjEuNVwiLFxyXG4gICAgXCJ2aXRlLXBsdWdpbi1lbGVjdHJvblwiOiBcIl4wLjI4LjRcIixcclxuICAgIFwidml0ZS1wbHVnaW4tZWxlY3Ryb24tcmVuZGVyZXJcIjogXCJeMC4xNC41XCIsXHJcbiAgICBcInZ1ZVwiOiBcIl4zLjQuMjFcIixcclxuICAgIFwidnVlLXRzY1wiOiBcIl4yLjAuNlwiXHJcbiAgfSxcclxuICBcImRlcGVuZGVuY2llc1wiOiB7XHJcbiAgICBcIkBtZHVpL2ljb25zXCI6IFwiXjEuMC4zXCIsXHJcbiAgICBcIkB0YWlsd2luZGNzcy92aXRlXCI6IFwiXjQuMS4xMVwiLFxyXG4gICAgXCJhanZcIjogXCJeOC4xNy4xXCIsXHJcbiAgICBcImFqdi1mb3JtYXRzXCI6IFwiXjMuMC4xXCIsXHJcbiAgICBcImFqdi1rZXl3b3Jkc1wiOiBcIl41LjEuMFwiLFxyXG4gICAgXCJheGlvc1wiOiBcIl4xLjExLjBcIixcclxuICAgIFwiYnJvdGxpLWNvbXByZXNzXCI6IFwiXjEuMy4zXCIsXHJcbiAgICBcImpzemlwXCI6IFwiXjMuMTAuMVwiLFxyXG4gICAgXCJtYXJrZWRcIjogXCJeMTYuMS4yXCIsXHJcbiAgICBcIm1kdWlcIjogXCJeMi4xLjRcIixcclxuICAgIFwicGluaWFcIjogXCJeMi4zLjFcIixcclxuICAgIFwic2Fzc1wiOiBcIl4xLjg5LjJcIixcclxuICAgIFwidGFpbHdpbmRjc3NcIjogXCJeNC4xLjExXCIsXHJcbiAgICBcInZ1ZS1jb2xvclwiOiBcIl4zLjMuMVwiLFxyXG4gICAgXCJ2dWUtaTE4blwiOiBcIl4xMS4xLjExXCIsXHJcbiAgICBcInZ1ZS1yb3V0ZXJcIjogXCJeNC41LjFcIlxyXG4gIH0sXHJcbiAgXCJ3ZWItdHlwZXNcIjogW1xyXG4gICAgXCIuL25vZGVfbW9kdWxlcy9tZHVpL3dlYi10eXBlcy56aC1jbi5qc29uXCJcclxuICBdXHJcbn1cclxuIl0sCiAgIm1hcHBpbmdzIjogIjtBQUEwUyxPQUFPLFFBQVE7QUFDelQsU0FBUyxvQkFBb0I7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
