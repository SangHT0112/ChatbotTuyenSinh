import os
import uuid
import json
import faiss
import numpy as np
from sentence_transformers import SentenceTransformer
import fitz
import pytesseract
from PIL import Image
import io
import requests
from fastapi import FastAPI, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv
from typing import Dict, List
import base64

load_dotenv()

# ================= Khởi tạo FastAPI app =================
app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ================= PDFVectorStore Class =================
class PDFVectorStore:
    def __init__(self, persist_dir: str = "vector_store"):
        self.persist_dir = persist_dir
        os.makedirs(persist_dir, exist_ok=True)
        
        self.embedding_model = SentenceTransformer("intfloat/multilingual-e5-large")
        self.dimension = 1024  # Cập nhật dimension
        self.index = None
        self.chunks = []
        self.file_chunk_mapping = {}
        self.file_metadata = {}
        
        self._load_from_disk()
    
    def _load_from_disk(self):
        """Load dữ liệu từ disk nếu có"""
        index_path = os.path.join(self.persist_dir, "index.faiss")
        metadata_path = os.path.join(self.persist_dir, "metadata.json")
        
        if os.path.exists(index_path) and os.path.exists(metadata_path):
            try:
                self.index = faiss.read_index(index_path)
                with open(metadata_path, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                    self.chunks = data['chunks']
                    self.file_chunk_mapping = {int(k): v for k, v in data['file_chunk_mapping'].items()}
                    self.file_metadata = data['file_metadata']
                print(f"Loaded {len(self.chunks)} chunks from disk")
            except Exception as e:
                print(f"Error loading from disk: {e}, creating new index")
                self.index = faiss.IndexFlatL2(self.dimension)
        else:
            self.index = faiss.IndexFlatL2(self.dimension)
            print("Created new empty index")
    
    def _save_to_disk(self):
        """Lưu dữ liệu xuống disk"""
        try:
            faiss.write_index(self.index, os.path.join(self.persist_dir, "index.faiss"))
            
            metadata = {
                'chunks': self.chunks,
                'file_chunk_mapping': self.file_chunk_mapping,
                'file_metadata': self.file_metadata
            }
            with open(os.path.join(self.persist_dir, "metadata.json"), 'w', encoding='utf-8') as f:
                json.dump(metadata, f, ensure_ascii=False, indent=2)
        except Exception as e:
            print(f"Error saving to disk: {e}")
    
    def render_pdf_pages_to_images(self, file_path: str, page_numbers: List[int]) -> List[Dict]:
        """Render các trang PDF thành base64 images cho Gemini"""
        images = []
        try:
            doc = fitz.open(file_path)
            for page_num in page_numbers:
                if 0 < page_num <= len(doc):
                    page = doc[page_num - 1]  # 0-indexed
                    pix = page.get_pixmap(matrix=fitz.Matrix(2, 2))  # Độ phân giải cao
                    img_bytes = pix.tobytes("png")
                    img_base64 = base64.b64encode(img_bytes).decode('utf-8')
                    images.append({"page": page_num, "image": img_base64})
            doc.close()
        except Exception as e:
            print(f"Error rendering images for {file_path}: {e}")
        return images
    
    def index_pdf_file(self, file_path: str, filename: str) -> bool:
        """Index một file PDF và thêm vào index hiện có"""
        try:
            file_id = str(uuid.uuid4())
            print(f"Processing {filename}")
            text = ""
            doc = fitz.open(file_path)
            has_text = False
            
            # Extract text và lưu page metadata
            page_texts = []
            for page_num, page in enumerate(doc, 1):
                page_text = page.get_text()
                text += page_text
                page_texts.append((page_num, page_text))
                if page_text.strip():
                    has_text = True
            
            # Fallback OCR nếu không có text
            if not has_text:
                print(f"Attempting OCR for {filename}")
                for page_num, page in enumerate(doc, 1):
                    pix = page.get_pixmap(matrix=fitz.Matrix(300/72, 300/72))
                    img = Image.open(io.BytesIO(pix.tobytes("png")))
                    ocr_text = pytesseract.image_to_string(img, lang='vie')
                    text += ocr_text
                    page_texts.append((page_num, ocr_text))
            
            doc.close()
            
            if not text.strip():
                print(f"Warning: No extractable text found in {filename}")
                return False
            
            # Chunking theo page để giữ ngữ cảnh
            chunk_size = 300
            step = 200
            pdf_chunks = []
            chunk_pages = []
            for page_num, page_text in page_texts:
                chunks = [page_text[i:i+chunk_size] for i in range(0, len(page_text), step)]
                pdf_chunks.extend(chunks)
                chunk_pages.extend([page_num] * len(chunks))
            
            if not pdf_chunks:
                return False
            
            # Tạo embeddings
            embeddings = self.embedding_model.encode(pdf_chunks)
            
            # Thêm vào index
            start_id = len(self.chunks)
            for i, (chunk, page_num) in enumerate(zip(pdf_chunks, chunk_pages)):
                self.file_chunk_mapping[start_id + i] = {
                    'filename': filename,
                    'page': page_num
                }
            
            self.chunks.extend(pdf_chunks)
            self.index.add(np.array(embeddings).astype("float32"))
            self.file_metadata[filename] = file_id
            
            # Lưu xuống disk
            self._save_to_disk()
            
            print(f"Successfully indexed {filename} with {len(pdf_chunks)} chunks")
            return True
            
        except Exception as e:
            print(f"Error processing {filename}: {str(e)}")
            return False
    
    def search(self, query: str, k: int = 5) -> tuple:
        """Tìm kiếm similarity, trả về indices và scores"""
        if len(self.chunks) == 0:
            return [], []
        
        q_vector = self.embedding_model.encode([query])
        q_vector = np.array(q_vector).astype("float32")
        
        distances, indices = self.index.search(q_vector, k)
        valid_indices = [i for i, d in zip(indices[0], distances[0]) if 0 <= i < len(self.chunks) and d < 1.0]
        valid_distances = [d for i, d in zip(indices[0], distances[0]) if 0 <= i < len(self.chunks) and d < 1.0]
        
        return valid_indices, valid_distances
    
    def get_chunk_info(self, indices: List[int]) -> List[Dict]:
        """Lấy thông tin chunk"""
        results = []
        for i in indices:
            if 0 <= i < len(self.chunks):
                results.append({
                    'file': self.file_chunk_mapping.get(i, {}).get('filename', 'unknown'),
                    'page': self.file_chunk_mapping.get(i, {}).get('page', 1),
                    'chunk': self.chunks[i],
                    'chunk_id': i
                })
        return results

    def delete_file(self, filename: str) -> bool:
        """Xóa các chunk và embeddings liên quan đến file"""
        try:
            indices_to_remove = [i for i, mapping in self.file_chunk_mapping.items() if mapping['filename'] == filename]
            
            if not indices_to_remove:
                return False
            
            for i in sorted(indices_to_remove, reverse=True):
                self.chunks.pop(i)
                self.file_chunk_mapping.pop(i)
            
            self.file_metadata.pop(filename, None)
            
            self.index = faiss.IndexFlatL2(self.dimension)
            if self.chunks:
                embeddings = self.embedding_model.encode(self.chunks)
                self.index.add(np.array(embeddings).astype("float32"))
            
            new_mapping = {}
            for i, chunk in enumerate(self.chunks):
                new_mapping[i] = self.file_chunk_mapping.get(i, {'filename': 'unknown', 'page': 1})
            self.file_chunk_mapping = new_mapping
            
            self._save_to_disk()
            return True
        except Exception as e:
            print(f"Error deleting file {filename}: {e}")
            return False

# ================= Khởi tạo global vector store =================
vector_store = PDFVectorStore()

# ================= Pydantic Models =================
class AskRequest(BaseModel):
    question: str

# ================= API Endpoints =================
@app.post("/uploadPDF")
async def upload_pdf(file: UploadFile = File(...)):
    try:
        if not file.filename.lower().endswith('.pdf'):
            return {"error": "Chỉ chấp nhận file PDF"}
        
        upload_dir = "public/pdfs"
        os.makedirs(upload_dir, exist_ok=True)
        file_path = os.path.join(upload_dir, file.filename)
        
        if os.path.exists(file_path):
            return {"error": "File đã tồn tại"}
        
        with open(file_path, "wb") as buffer:
            content = await file.read()
            if len(content) == 0:
                return {"error": "File rỗng"}
            buffer.write(content)
        
        success = vector_store.index_pdf_file(file_path, file.filename)
        
        if success:
            return {
                "message": f"PDF uploaded & indexed thành công",
                "total_chunks": len(vector_store.chunks),
                "total_files": len(vector_store.file_metadata)
            }
        else:
            if os.path.exists(file_path):
                os.remove(file_path)
            return {"error": "Không thể xử lý file PDF"}
            
    except Exception as e:
        return {"error": f"Lỗi server: {str(e)}"}

@app.post("/askPDF")
async def ask_pdf(request: AskRequest):
    try:
        if len(vector_store.chunks) == 0:
            return {"error": "Chưa có PDF nào được upload để tìm kiếm."}
        
        indices, scores = vector_store.search(request.question, k=5)
        
        if not indices:
            return {"error": "Không tìm thấy dữ liệu liên quan trong PDF."}
        
        chunk_info = vector_store.get_chunk_info(indices)
        
        # Thu thập file và trang liên quan
        related_pages = {}
        for ci in chunk_info:
            filename = ci['file']
            page = ci['page']
            if filename not in related_pages:
                related_pages[filename] = []
            related_pages[filename].append(page)
        
        # Giới hạn số trang mỗi file (tối đa 2 trang/file, tổng 3 trang)
        all_images = []
        total_pages = 0
        for filename, pages in related_pages.items():
            if total_pages >= 3:
                break
            file_path = os.path.join("public/pdfs", filename)
            unique_pages = list(set(pages))[:2]  # Giới hạn 2 trang mỗi file
            images = vector_store.render_pdf_pages_to_images(file_path, unique_pages)
            all_images.extend(images)
            total_pages += len(unique_pages)
        
        context = "\n\n".join([f"File: {ci['file']}, Trang: {ci['page']}\nNội dung: {ci['chunk']}" for ci in chunk_info])
        
        # Gọi Gemini API
        api_key = os.getenv("GOOGLE_API_KEY_1")
        if not api_key:
            return {"error": "Google API key not found"}
        
        url = f"https://generativelanguage.googleapis.com/v1/models/gemini-1.5-flash:generateContent?key={api_key}"
        
        parts = [{
            "text": f"""
                Bạn là một trợ lý tư vấn tuyển sinh Đại học Tiền Giang. Dựa trên nội dung văn bản và hình ảnh từ các file PDF:

                {context}

                Câu hỏi: {request.question}

                Yêu cầu:
                - Phân tích cả văn bản và hình ảnh để trả lời chính xác bằng tiếng Việt.
                - Nếu có thông tin liên quan, tóm tắt rõ ràng, dùng gạch đầu dòng.
                - Nếu có bảng hoặc sơ đồ, chuyển thành danh sách dễ đọc.
                - Nếu không tìm thấy thông tin liên quan, trả lời: "Không tìm thấy thông tin liên quan trong tài liệu."
                - Đảm bảo câu trả lời ngắn gọn, dễ hiểu.
            """
        }]
        
        for img in all_images:
            parts.append({
                "inline_data": {
                    "mime_type": "image/png",
                    "data": img['image']
                }
            })
        
        response = requests.post(
            url,
            headers={"Content-Type": "application/json"},
            json={"contents": [{"parts": parts}]},
        )

        if response.status_code != 200:
            return {"error": f"Gemini API failed: {response.status_code}, {response.text}"}

        data = response.json()
        answer = (
            data.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [{}])[0]
            .get("text", "Xin lỗi, tôi không thể trả lời câu hỏi này.")
        )

        return {
            "question": request.question, 
            "answer": answer,
            "related_files": list(related_pages.keys()),
            "related_pages": {k: list(set(v)) for k, v in related_pages.items()},
            "confidence_scores": scores.tolist() if len(scores) > 0 else []
        }

    except Exception as e:
        return {"error": f"Lỗi xử lý: {str(e)}"}

# ================= Management APIs =================
@app.get("/stats")
async def get_stats():
    """Lấy thống kê về hệ thống"""
    files = list(vector_store.file_metadata.keys())
    chunk_distribution = {}
    for filename in files:
        count = sum(1 for f in vector_store.file_chunk_mapping.values() if f['filename'] == filename)
        chunk_distribution[filename] = count
    
    return {
        "total_files": len(files),
        "total_chunks": len(vector_store.chunks),
        "chunks_per_file": chunk_distribution
    }

@app.delete("/file/{filename}")
async def delete_file(filename: str):
    """Xóa file và các chunk liên quan"""
    try:
        file_path = os.path.join("public/pdfs", filename)
        if os.path.exists(file_path):
            os.remove(file_path)
        
        success = vector_store.delete_file(filename)
        if success:
            return {"message": f"Đã xóa file {filename} và các chunk liên quan"}
        else:
            return {"message": f"Không tìm thấy chunk nào liên quan đến {filename}"}
    except Exception as e:
        return {"error": str(e)}

# ================= Health Check =================
@app.get("/")
async def root():
    return {"message": "TGU Admission Chat API is running!"}

# ================= Startup =================
@app.on_event("startup")
async def startup_event():
    print(f"Vector store loaded with {len(vector_store.chunks)} chunks from {len(vector_store.file_metadata)} files")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)