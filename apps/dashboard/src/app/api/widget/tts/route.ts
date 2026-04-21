export async function POST(request: Request) {
  // TODO: Proxy text to ElevenLabs TTS API
  // Return audio/mpeg stream

  return new Response(JSON.stringify({ error: "Not implemented" }), {
    status: 501,
    headers: { "Content-Type": "application/json" },
  });
}
