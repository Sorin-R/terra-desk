import { useLayoutEffect, useRef } from 'react'

export function DeskLogo({ pixels, size = 72 }: { pixels: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, 96, 96)
    if (pixels.length !== 49152 || !/^[A-Za-z0-9+/]+$/.test(pixels)) return
    const data = ctx.createImageData(96, 96)
    const bytes = atob(pixels)
    for (let i = 0; i < bytes.length; i++) data.data[i] = bytes.charCodeAt(i)
    ctx.putImageData(data, 0, 0)
  }, [pixels])
  return (
    <canvas
      role="img"
      aria-label="Business logo"
      ref={ref}
      width={96}
      height={96}
      style={{ width: size, height: size, display: 'block', flexShrink: 0, borderRadius: 8 }}
    />
  )
}
