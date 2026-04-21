import { Button } from "@/components/ui/button";

export default function DocsPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Documents</h1>
        <div className="flex gap-2">
          <Button>Upload PDF</Button>
          <Button variant="outline">Add URL</Button>
        </div>
      </div>
      <div className="rounded-lg border border-dashed p-12 text-center text-sm text-muted-foreground">
        No documents yet. Upload a PDF or add a URL to get started.
      </div>
    </div>
  );
}
