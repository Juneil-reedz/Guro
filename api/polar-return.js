export default function handler(req, res) {
  if (req.method !== "GET") return res.status(405).end();
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).send(`<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>E-Pandu billing</title><h1>Return to E-Pandu</h1>
    <p>Open Account and choose Check subscription. Student features unlock after Polar confirms payment.</p></html>`);
}
