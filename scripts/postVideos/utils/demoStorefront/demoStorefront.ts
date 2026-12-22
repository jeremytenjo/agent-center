import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

const style = `
  * { box-sizing: border-box; margin: 0 }
  body { font: 15px/1.5 -apple-system, system-ui, sans-serif; color: #1c1917; background: #fafaf9 }
  header { display: flex; justify-content: space-between; align-items: center; padding: 18px 40px; background: #fff; border-bottom: 1px solid #e7e5e4 }
  header b { font-size: 18px; letter-spacing: -0.01em }
  nav { display: flex; gap: 24px; color: #57534e }
  main { padding: 36px 40px; max-width: 1080px; margin: 0 auto }
  h1 { font-size: 30px; letter-spacing: -0.02em; margin-bottom: 20px }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px }
  .card { background: #fff; border: 1px solid #e7e5e4; border-radius: 14px; overflow: hidden }
  .swatch { height: 180px }
  .card > div:last-child { padding: 14px 16px }
  .muted { color: #78716c }
  .product { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; align-items: start }
  .product .swatch { height: 380px; border-radius: 18px }
  .button { display: inline-block; margin-top: 20px; padding: 12px 22px; border-radius: 999px; background: #1c1917; color: #fff; font-weight: 600 }
  .row { display: flex; justify-content: space-between; padding: 14px 0; border-bottom: 1px solid #e7e5e4 }
  .panel { background: #fff; border: 1px solid #e7e5e4; border-radius: 14px; padding: 22px }
  label { display: block; margin: 14px 0 6px; color: #57534e; font-size: 13px }
  .field { border: 1px solid #d6d3d1; border-radius: 10px; padding: 10px 12px; background: #fff }
`

/** A small round mark for the tab's favicon. */
const icon = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="#d6c7ae"/><text x="16" y="22" font-family="sans-serif" font-size="17" font-weight="700" text-anchor="middle" fill="#1c1917">N</text></svg>',
)}`

const products = [
  { name: 'Linen shirt', price: '$68', color: '#d6c7ae' },
  { name: 'Canvas tote', price: '$34', color: '#a8b5a2' },
  { name: 'Wool beanie', price: '$28', color: '#9fb0c7' },
]

const layout = (title: string, body: string): string =>
  `<!doctype html><html><head><title>${title}</title><link rel="icon" href="${icon}"><style>${style}</style></head><body>
  <header><b>Northfield Goods</b><nav><span>Shop</span><span>About</span><span>Cart (1)</span></nav></header>
  <main>${body}</main></body></html>`

const pages: Partial<Record<string, () => string>> = {
  '/': () =>
    layout(
      'Storefront',
      `<h1>New this week</h1><div class="grid">${products
        .map(
          (product) =>
            `<div class="card"><div class="swatch" style="background:${product.color}"></div><div><b>${product.name}</b><div class="muted">${product.price}</div></div></div>`,
        )
        .join('')}</div>`,
    ),
  '/products/linen-shirt': () =>
    layout(
      'Linen shirt · Storefront',
      `<div class="product"><div class="swatch" style="background:#d6c7ae"></div><div>
      <h1>Linen shirt</h1><div class="muted">$68 · Natural</div>
      <p style="margin-top:14px">Washed linen with a relaxed fit, made for warm days.</p>
      <span class="button">Add to cart</span></div></div>`,
    ),
  '/cart': () =>
    layout(
      'Cart · Storefront',
      `<h1>Your cart</h1><div class="panel">
      <div class="row"><span>Linen shirt · Natural · M</span><b>$68</b></div>
      <div class="row"><span class="muted">Shipping</span><span>Free</span></div>
      <div class="row" style="border:0"><b>Total</b><b>$68</b></div>
      <span class="button">Checkout</span></div>`,
    ),
  '/checkout': () =>
    layout(
      'Checkout · Storefront',
      `<h1>Checkout</h1><div class="product"><div class="panel">
      <label>Email</label><div class="field">alex@example.com</div>
      <label>Shipping address</label><div class="field">12 Harbor Street, Portland</div>
      <label>Card</label><div class="field">•••• 4242</div>
      <span class="button">Pay $68</span></div>
      <div class="panel"><div class="row"><span>Linen shirt</span><b>$68</b></div>
      <div class="row" style="border:0"><b>Total</b><b>$68</b></div></div></div>`,
    ),
}

/** Serves a small fictional storefront on localhost for post videos. */
export async function startDemoStorefront(): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    const page = pages[request.url ?? '/']
    response.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' })
    response.end(page ? page() : layout('Not found', '<h1>Not found</h1>'))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    server,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  }
}
