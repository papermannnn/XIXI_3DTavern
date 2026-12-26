import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// Windows 下 esbuild 通过临时文件传递大块代码；共享 TEMP 可能允许写入却拒绝删除。
if (process.platform === 'win32' && process.env.npm_lifecycle_event === 'build') {
  const scratch = resolve('.tmp', 'vite-build')
  mkdirSync(scratch, { recursive: true })
  process.env.TMP = process.env.TEMP = scratch
}

// assets/ 作为 publicDir 静态根：manifest.json、gltf/x.glb 由前端基于 import.meta.env.BASE_URL 拼接
// （与 assets/manifest.json 里 file 字段的写法一致，前端不手写带域名根的绝对资源路径）
//
// /api 代理到修仙 runtime。**Bearer 令牌只在代理层注入**：
//   - 客户端代码里没有任何 token（红线：不在浏览器持有凭证）
//   - 令牌从启动 dev server 时的环境变量 XIANXIA_TOKEN 读取
//   - 生产环境走同域鉴权网关，不经过这个代理
const API_TARGET = process.env.XIANXIA_API ?? 'http://127.0.0.1:5311'
const AUTH_TARGET = process.env.XIANXIA_AUTH_API ?? 'http://127.0.0.1:5311'
const API_TOKEN = process.env.XIANXIA_TOKEN?.trim()
// Simulator extensions require explicit opt-in and one loopback backend.
const simulator = process.env.VITE_SOCIAL_SIMULATOR === '1' && !API_TOKEN
  && /^http:\/\/127\.0\.0\.1:\d+$/.test(API_TARGET) && AUTH_TARGET === API_TARGET

export default defineConfig({
  base: process.env.VITE_BASE ?? '/XIXI_3DTavern/',
  plugins: [vue()],
  define: { 'import.meta.env.VITE_SOCIAL_SIMULATOR': JSON.stringify(simulator ? '1' : '0') },
  publicDir: 'assets',
  server: {
    port: 5310,
    host: '127.0.0.1',
    proxy: {
      // 平台账号（注册/登录）与控制面同源，开发期由契约模拟器回放
      '/api/auth': {
        target: AUTH_TARGET,
        changeOrigin: true,
      },
      '/api': {
        target: API_TARGET,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', (proxyReq) => {
            if (API_TOKEN && !proxyReq.hasHeader('authorization')) {
              proxyReq.setHeader('Authorization', `Bearer ${API_TOKEN}`)
            }
          })
        },
      },
    },
  },
  build: { target: 'es2020', chunkSizeWarningLimit: 1200 },
})
