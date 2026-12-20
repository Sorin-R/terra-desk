import { defineConfig } from 'vite'

export default defineConfig({
  build: { cssCodeSplit: false },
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
