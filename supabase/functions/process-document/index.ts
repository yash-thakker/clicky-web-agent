// Supabase Edge Function: process-document
// Triggered after PDF upload or URL submission
//
// Flow:
// 1. PDF: download from Storage → pdf-parse → extract text
//    URL: fetch → cheerio → extract main content
// 2. Split into ~500 token chunks with 50 token overlap
// 3. Batch embed via OpenAI text-embedding-3-small
// 4. Insert chunks into document_chunks table
// 5. Update document status to 'ready' or 'failed'

Deno.serve(async (req) => {
  try {
    const { document_id, project_id } = await req.json();

    // TODO: Implement full pipeline
    // For now, return success placeholder
    return new Response(
      JSON.stringify({ success: true, document_id }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: (error as Error).message }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});
