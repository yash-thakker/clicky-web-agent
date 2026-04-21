export default function EmbedPage() {
  const embedSnippet = `<script src="https://yourapp.pages.dev/widget.js" data-key="proj_xxxx" async></script>`;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Embed Widget</h1>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Add this script tag to your website to embed the Clicky support widget.
        </p>
        <div className="relative">
          <pre className="rounded-lg bg-muted p-4 text-sm font-mono overflow-x-auto">
            {embedSnippet}
          </pre>
        </div>
      </div>
    </div>
  );
}
