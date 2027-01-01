import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    cssCodeSplit: false,
    rolldownOptions: {
      input: {
        index: resolve(import.meta.dirname, 'index.html'),
        quote: resolve(import.meta.dirname, 'quote.html'),
        booking: resolve(import.meta.dirname, 'booking.html'),
        portal: resolve(import.meta.dirname, 'portal.html'),
      },
    },
  },
  plugins: [
    {
      name: 'desk-first-paint',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          // Apply the saved look before the browser paints the shell.
          return html.replace('<script type="module"', '<script blocking="render" type="module"')
        },
      },
    },
  ],
})
