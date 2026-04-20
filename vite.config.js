import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import {Agent  }from 'https'

export default defineConfig({
  plugins: [vue()],
  server: {
    // proxy: {
    //   '/binance-api': { // 现货
    //     target: 'https://api.binance.com',
    //     changeOrigin: true,
    //     // agent: new https.Agent(),
    //     agent: new Agent({ keepAlive: true, keepAliveMsecs: 20000 }),
    //     rewrite: (path) => path.replace(/^\/binance-api/, '')
    //   },
    //   '/binance-fapi': { // 合约
    //     target: 'https://fapi.binance.com',
    //     changeOrigin: true,
    //     // agent: new https.Agent(),
    //     agent: new Agent({ keepAlive: true, keepAliveMsecs: 20000 }),
    //     rewrite: (path) => path.replace(/^\/binance-fapi/, '')
    //   }
    // }
  }
})