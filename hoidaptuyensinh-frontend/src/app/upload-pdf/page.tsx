import { PdfUploadForm } from "@/components/form/pdf-upload-form"

export default function Home() {
  return (
    <main className="min-h-screen bg-background py-12 px-4">
      <div className="max-w-4xl mx-auto">
        <div className="text-center mb-12">
          <h1 className="text-4xl font-bold text-foreground mb-3 text-balance">Tải lên tài liệu PDF</h1>
          <p className="text-lg text-muted-foreground text-pretty">Kéo thả hoặc chọn file PDF để xử lý và phân tích</p>
        </div>

        <PdfUploadForm />
      </div>
    </main>
  )
}
