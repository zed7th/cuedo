import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// CueDo Web Vite 配置：本地开发代理 /api 与 /mcp 至后端 3000 端口，生产构建输出至 dist
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/mcp': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rolldownOptions: {
      output: {
        // 将核心第三方依赖拆分为独立缓存 chunk，提升首屏性能并消除单包过大警告
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-radix',
              test: /node_modules[\\/](@radix-ui|@floating-ui|aria-hidden|react-remove-scroll)[\\/]/,
              priority: 28,
            },
            {
              name: 'vendor-dnd',
              test: /node_modules[\\/]@dnd-kit[\\/]/,
              priority: 25,
            },
            {
              name: 'vendor-icons',
              test: /node_modules[\\/]lucide-react[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-zod',
              test: /node_modules[\\/]zod[\\/]/,
              priority: 15,
            },
          ],
        },
      },
    },
  },
});
