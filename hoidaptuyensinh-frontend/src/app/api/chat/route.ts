import { NextResponse } from "next/server";
import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import { Pinecone } from "@pinecone-database/pinecone";
import { PineconeStore } from "@langchain/pinecone";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const { message, year }: { message: string; year?: string } = await req.json();
    console.log("Received query:", message, "Year filter:", year);

    // Kiểm tra env variables
    if (!process.env.GOOGLE_API_KEY || !process.env.PINECONE_API_KEY || !process.env.PINECONE_INDEX_NAME) {
      throw new Error("Missing environment variables: GOOGLE_API_KEY, PINECONE_API_KEY, or PINECONE_INDEX_NAME");
    }

    let context = "Không có tài liệu cụ thể.";
    try {
      const embeddings = new GoogleGenerativeAIEmbeddings({
        apiKey: process.env.GOOGLE_API_KEY,
        model: "embedding-001",
      });

      const pinecone = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
      const pineconeIndex = pinecone.index(process.env.PINECONE_INDEX_NAME);

      console.log("Connecting to Pinecone...");
      const vectorStore = await PineconeStore.fromExistingIndex(embeddings, { pineconeIndex });
      const filter = year ? { year: { $eq: year } } : undefined;
      console.log("Searching Pinecone with filter:", filter);
      const results = await vectorStore.similaritySearch(message, 2, { filter }); // Giảm topK để tiết kiệm quota
      console.log("Pinecone results:", results);
      context = results.map((r) => `Source: ${r.metadata.fileName}\n${r.pageContent}`).join("\n\n");
      console.log("Retrieved context:", context.slice(0, 200) + (context.length > 200 ? "..." : ""));
    } catch (pineconeError) {
      console.error("Pinecone retrieval failed:", pineconeError);
      context = "Không thể truy xuất tài liệu do lỗi quota hoặc kết nối.";
    }

    const systemPrompt = `Bạn là AI tư vấn tuyển sinh cho Trường Đại học Tiền Giang. 
Dựa trên tài liệu sau, trả lời câu hỏi chính xác bằng tiếng Việt. 
Nếu không có tài liệu liên quan, trả lời dựa trên kiến thức chung về TGU.

Tài liệu liên quan:
${context}

Câu hỏi: ${message}`;

    const apiKey = process.env.GOOGLE_API_KEY;
    const url = `https://generativelanguage.googleapis.com/v1/models/gemini-2.5-flash:generateContent?key=${apiKey}`;

    console.log("Sending to Gemini API...");
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: systemPrompt }],
          },
        ],
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Gemini API error:", response.status, errorText);
      throw new Error(`Gemini API failed: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    const text =
      data.candidates?.[0]?.content?.parts?.[0]?.text ||
      "Xin lỗi, tôi không thể trả lời câu hỏi này.";

    console.log("Gemini response:", text);
    return NextResponse.json({ message: text });
  } catch (error) {
    console.error("Chat error:", error);
    return NextResponse.json(
      { message: `Lỗi: ${error instanceof Error ? error.message : "Không thể xử lý câu hỏi."}` },
      { status: 500 }
    );
  }
}