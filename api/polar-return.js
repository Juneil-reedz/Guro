export default function handler(req, res) {
  if (req.method !== "GET") return res.status(405).end();
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).send(`<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Pandu billing</title><h1>Return to Pandu</h1>
    <p>Open the teacher app and choose Sync. Your subscription appears after Polar confirms payment.</p></html>`);
}
