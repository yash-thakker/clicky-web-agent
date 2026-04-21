export async function POST(request: Request) {
  // TODO: Submit URL, trigger fetch + cheerio + chunk + embed

  return new Response(JSON.stringify({ error: "Not implemented" }), {
    status: 501,
    headers: { "Content-Type": "application/json" },
  });
}
