// The web dev server forwards the API and the payment provider, as nginx does in the packaged app.
// The ports follow SERVER_PORT and PAYSIM_PORT, with the usual ones when unset.
const server = process.env.SERVER_PORT || '3000';
const paysim = process.env.PAYSIM_PORT || '4242';

export default {
  '/api': { target: `http://localhost:${server}`, ws: true, changeOrigin: false },
  '/psp': { target: `http://localhost:${paysim}`, pathRewrite: { '^/psp': '' }, changeOrigin: false },
};
