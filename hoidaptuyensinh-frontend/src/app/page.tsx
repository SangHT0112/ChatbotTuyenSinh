"use client"

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Bot, Send, User, Upload, Trash2 } from "lucide-react";

interface Message {
  id: string;
  content: string;
  role: "user" | "assistant" | "error";
}

export default function TGUAdmissionChat() {
  const [input, setInput] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "1",
      content: "Xin chào! Tôi là AI tư vấn tuyển sinh Đại học Tiền Giang. Upload PDF và hỏi tôi nhé!",
      role: "assistant",
    },
  ]);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

 const handleUploadFiles = async () => {
  if (files.length === 0) return;

  setIsUploading(true);
  try {
    const formData = new FormData();
    files.forEach((file) => formData.append("file", file));

    const response = await fetch("http://localhost:8000/uploadPDF", {
      method: "POST",
      body: formData,
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Upload failed");
    }

    setMessages((prev) => [
      ...prev,
      { 
        id: Date.now().toString(), 
        content: result.message || `${files.length} file PDF đã được xử lý!`, 
        role: "assistant" 
      },
    ]);
    setFiles([]);
  } catch (error) {
    console.error("Upload error:", error);
    // SỬA LỖI Ở ĐÂY
    const errorMessage = error instanceof Error ? error.message : "Upload failed";
    setMessages((prev) => [
      ...prev,
      { 
        id: Date.now().toString(), 
        content: `Lỗi upload: ${errorMessage}`, 
        role: "error" 
      },
    ]);
  } finally {
    setIsUploading(false);
  }
};

const handleSendMessage = async () => {
  if (!input.trim()) return;

  const userMessage: Message = { 
    id: Date.now().toString(), 
    content: input.trim(), 
    role: "user" 
  };
  setMessages((prev) => [...prev, userMessage]);
  setInput("");
  setIsLoading(true);

  try {
    const response = await fetch("http://localhost:8000/askPDF", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: input.trim() }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Không thể xử lý câu hỏi");
    }

    let assistantContent = data.answer;
    if (data.related_files && data.related_files.length > 0) {
      assistantContent += `\n\n📁 Tham khảo từ: ${data.related_files.join(', ')}`;
    }

    setMessages((prev) => [
      ...prev,
      { 
        id: (Date.now() + 1).toString(), 
        content: assistantContent, 
        role: "assistant" 
      },
    ]);
  } catch (error) {
    console.error("Chat error:", error);
    // SỬA LỖI Ở ĐÂY
    const errorMessage = error instanceof Error ? error.message : "Chat failed";
    setMessages((prev) => [
      ...prev,
      { 
        id: (Date.now() + 1).toString(), 
        content: `Lỗi: ${errorMessage}`, 
        role: "error" 
      },
    ]);
  } finally {
    setIsLoading(false);
  }
};

  return (
    <div className="min-h-screen bg-gradient-to-br from-background to-primary/5 flex flex-col">
      <Card className="m-4 max-w-2xl mx-auto flex-1 flex flex-col">
        <CardHeader>
          <CardTitle className="text-lg">Tư vấn Tuyển sinh Đại học Tiền Giang</CardTitle>
        </CardHeader>
        <CardContent className="flex-1 flex flex-col p-0">
          <ScrollArea className="flex-1 p-4">
            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex gap-2 mb-3 ${message.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {message.role === "assistant" && <Bot className="h-6 w-6 text-primary" />}
                <div
                  className={`max-w-[80%] p-3 rounded-lg whitespace-pre-wrap ${
                    message.role === "user"
                      ? "bg-primary text-primary-foreground"
                      : message.role === "error"
                      ? "bg-destructive text-destructive-foreground"
                      : "bg-muted"
                  }`}
                >
                  <p className="text-sm">{message.content}</p>
                </div>
                {message.role === "user" && <User className="h-6 w-6 text-secondary" />}
              </div>
            ))}
            {(isLoading || isUploading) && (
              <div className="flex gap-2 justify-start">
                <Bot className="h-6 w-6 text-primary" />
                <div className="bg-muted p-3 rounded-lg">
                  <div className="flex gap-1">
                    <div className="w-2 h-2 bg-primary rounded-full animate-bounce" />
                    <div className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: "0.1s" }} />
                    <div className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: "0.2s" }} />
                  </div>
                </div>
              </div>
            )}
          </ScrollArea>
          <div className="p-4 border-t">
            <div className="flex flex-col gap-2">
              <div className="flex gap-2">
                <Input
                  type="file"
                  accept=".pdf"
                  multiple
                  onChange={(e) => setFiles(Array.from(e.target.files || []))}
                  disabled={isUploading || isLoading}
                  className="flex-1"
                />
                <Button 
                  onClick={handleUploadFiles} 
                  disabled={isUploading || isLoading || files.length === 0} 
                  size="icon"
                >
                  {isUploading ? (
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                </Button>
              </div>
              
              {files.length > 0 && (
                <div className="text-xs text-muted-foreground p-2 bg-muted rounded">
                  <p>Chuẩn bị upload:</p>
                  {files.map((file, index) => (
                    <div key={index} className="flex items-center gap-1 ml-2">
                      <span>• {file.name}</span>
                      {file.size > 10 * 1024 * 1024 && (
                        <span className="text-orange-500">(Lớn, có thể chậm)</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
              
              <div className="flex gap-2">
                <Input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Hỏi về tuyển sinh TGU..."
                  disabled={isLoading}
                  className="flex-1"
                  onKeyPress={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                />
                <Button
                  onClick={handleSendMessage}
                  disabled={isLoading || !input.trim()}
                  size="icon"
                >
                  <Send className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}