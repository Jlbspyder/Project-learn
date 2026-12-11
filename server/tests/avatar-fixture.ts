import { createCanvas } from '@napi-rs/canvas'

// Hand-drawn synthetic adult fixture. Never a claimed live AI output.
export function avatarFixture() {
  const canvas = createCanvas(512, 512),
    c = canvas.getContext('2d')
  c.fillStyle = '#f5e3d9'
  c.fillRect(0, 0, 512, 512)
  c.fillStyle = '#57795e'
  c.beginPath()
  c.ellipse(256, 500, 160, 170, 0, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = '#45342e'
  c.beginPath()
  c.ellipse(256, 215, 139, 160, 0, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = '#a97554'
  c.beginPath()
  c.ellipse(256, 245, 106, 130, 0, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = '#45342e'
  c.beginPath()
  c.ellipse(240, 127, 105, 50, -0.25, 0, Math.PI * 2)
  c.fill()
  c.strokeStyle = '#322b29'
  c.lineWidth = 8
  for (const x of [209, 301]) {
    c.beginPath()
    c.ellipse(x, 233, 38, 29, 0, 0, Math.PI * 2)
    c.stroke()
  }
  c.beginPath()
  c.moveTo(247, 233)
  c.lineTo(263, 233)
  c.stroke()
  c.fillStyle = '#322b29'
  for (const x of [209, 301]) {
    c.beginPath()
    c.arc(x, 235, 5, 0, Math.PI * 2)
    c.fill()
  }
  c.strokeStyle = '#7d4038'
  c.lineWidth = 6
  c.beginPath()
  c.arc(256, 285, 36, 0.15, Math.PI - 0.15)
  c.stroke()
  return canvas.encode('png')
}
