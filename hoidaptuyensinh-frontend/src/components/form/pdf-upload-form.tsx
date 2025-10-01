"use client"

import { useState, useCallback } from "react"
import { useDropzone } from "react-dropzone"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Upload, FileText, X, CheckCircle2, AlertCircle, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"

interface UploadedFile {
  id: string
  name: string
  size: number
  status: "uploading" | "success" | "error"
  progress: number
  error?: string
}

export function PdfUploadForm() {
  const [files, setFiles] = useState<UploadedFile[]>([])
  const [isUploading, setIsUploading] = useState(false)

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    const newFiles: UploadedFile[] = acceptedFiles.map((file) => ({
      id: Math.random().toString(36).substring(7),
      name: file.name,
      size: file.size,
      status: "uploading" as const,
      progress: 0,
    }))

    setFiles((prev) => [...prev, ...newFiles])
    setIsUploading(true)

    // Upload each file to Python backend
    for (const [index, file] of acceptedFiles.entries()) {
      const fileId = newFiles[index].id

      try {
        const formData = new FormData()
        formData.append("file", file)

        // Simulate progress
        const progressInterval = setInterval(() => {
          setFiles((prev) =>
            prev.map((f) => (f.id === fileId && f.progress < 90 ? { ...f, progress: f.progress + 10 } : f)),
          )
        }, 200)

        // Gọi API Python backend
        const response = await fetch("http://localhost:8000/uploadPDF", {
          method: "POST",
          body: formData,
        })

        clearInterval(progressInterval)

        if (!response.ok) {
          const errorData = await response.json()
          throw new Error(errorData.error || "Upload failed")
        }

        const result = await response.json()

        setFiles((prev) => 
          prev.map((f) => 
            f.id === fileId ? { 
              ...f, 
              status: "success", 
              progress: 100 
            } : f
          )
        )

        console.log("Upload success:", result)

      } catch (error) {
        console.error("Upload error:", error)
        const errorMessage = error instanceof Error ? error.message : "Không thể tải lên file"
        
        setFiles((prev) =>
          prev.map((f) =>
            f.id === fileId
              ? {
                  ...f,
                  status: "error",
                  progress: 0,
                  error: errorMessage,
                }
              : f,
          ),
        )
      }
    }

    setIsUploading(false)
  }, [])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      "application/pdf": [".pdf"],
    },
    multiple: true,
  })

  const removeFile = (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id))
  }

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return "0 Bytes"
    const k = 1024
    const sizes = ["Bytes", "KB", "MB", "GB"]
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i]
  }

  const retryUpload = async (file: UploadedFile) => {
    // Tạo file object từ thông tin hiện có
    const fileObj = new File([], file.name, { 
      type: "application/pdf",
      lastModified: Date.now()
    })

    // Gọi lại onDrop với file này
    await onDrop([fileObj])
  }

  return (
    <div className="space-y-6">
      <Card className="border-2 border-dashed border-border hover:border-primary/50 transition-colors">
        <CardContent className="pt-6">
          <div
            {...getRootProps()}
            className={cn(
              "flex flex-col items-center justify-center py-12 px-6 cursor-pointer rounded-lg transition-colors",
              isDragActive && "bg-primary/5",
            )}
          >
            <input {...getInputProps()} />
            <div className="flex flex-col items-center text-center space-y-4">
              <div className="p-4 bg-primary/10 rounded-full">
                <Upload className="w-8 h-8 text-primary" />
              </div>
              <div>
                <p className="text-lg font-semibold text-foreground mb-1">
                  {isDragActive ? "Thả file vào đây" : "Kéo thả file PDF vào đây"}
                </p>
                <p className="text-sm text-muted-foreground">
                  Tải lên tài liệu PDF để AI có thể trả lời câu hỏi
                </p>
              </div>
              <Button 
                type="button" 
                variant="outline" 
                size="lg" 
                className="mt-2 bg-transparent"
                disabled={isUploading}
              >
                {isUploading ? "Đang tải lên..." : "Chọn file PDF"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {files.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Danh sách file đã tải lên</CardTitle>
            <CardDescription>
              {files.filter((f) => f.status === "success").length} / {files.length} file đã hoàn thành
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {files.map((file) => (
                <div key={file.id} className="flex items-start gap-4 p-4 rounded-lg border border-border bg-card">
                  <div className="flex-shrink-0 mt-1">
                    <FileText className="w-8 h-8 text-primary" />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-foreground truncate">{file.name}</p>
                        <p className="text-sm text-muted-foreground">{formatFileSize(file.size)}</p>
                      </div>

                      <div className="flex items-center gap-2">
                        {file.status === "uploading" && <Loader2 className="w-5 h-5 text-primary animate-spin" />}
                        {file.status === "success" && <CheckCircle2 className="w-5 h-5 text-green-600" />}
                        {file.status === "error" && <AlertCircle className="w-5 h-5 text-destructive" />}
                        <Button 
                          variant="ghost" 
                          size="icon" 
                          onClick={() => removeFile(file.id)} 
                          className="h-8 w-8"
                          disabled={file.status === "uploading"}
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>

                    {file.status === "uploading" && (
                      <div className="space-y-2">
                        <Progress value={file.progress} className="h-2" />
                        <p className="text-xs text-muted-foreground">
                          Đang tải lên... {file.progress}%
                        </p>
                      </div>
                    )}

                    {file.status === "error" && (
                      <div className="space-y-2">
                        <p className="text-sm text-destructive">{file.error}</p>
                        <Button 
                          variant="outline" 
                          size="sm" 
                          onClick={() => retryUpload(file)}
                          className="mt-1"
                        >
                          Thử lại
                        </Button>
                      </div>
                    )}

                    {file.status === "success" && (
                      <p className="text-sm text-green-600">Đã tải lên và xử lý thành công</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {files.length > 0 && files.every((f) => f.status === "success") && (
        <Card className="bg-primary/5 border-primary/20">
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="w-6 h-6 text-primary flex-shrink-0" />
              <div>
                <p className="font-semibold text-foreground">Tất cả file đã được tải lên thành công!</p>
                <p className="text-sm text-muted-foreground">
                  File PDF của bạn đã được index và sẵn sàng để hỏi đáp với AI
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {files.length > 0 && files.some(f => f.status === "error") && (
        <Card className="bg-destructive/5 border-destructive/20">
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <AlertCircle className="w-6 h-6 text-destructive flex-shrink-0" />
              <div>
                <p className="font-semibold text-foreground">Một số file tải lên thất bại</p>
                <p className="text-sm text-muted-foreground">
                  Vui lòng kiểm tra file và thử lại
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}