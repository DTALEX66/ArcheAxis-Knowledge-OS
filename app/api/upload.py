"""
File upload API for multi-format document import
"""
import hashlib
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile

router = APIRouter(prefix="/api/v1/upload", tags=["upload"])


UPLOAD_DIR = Path("data/uploads")
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_EXTENSIONS = {
    "pdf": ["application/pdf"],
    "epub": ["application/epub+zip"],
    "audio": ["audio/mpeg", "audio/wav", "audio/ogg", "audio/m4a"],
    "video": ["video/mp4", "video/webm", "video/ogg"],
    "text": ["text/plain", "text/markdown"],
}

# 与正式工作区 app.workspace.service.MAX_INTAKE_UPLOAD_BYTES 保持同一本地上限。
# 按 limit + 1 读取，超限立即拒绝，避免单请求无界占用内存。
MAX_UPLOAD_BYTES = 25 * 1024 * 1024

SUFFIX_BY_CATEGORY = {
    "pdf": ".pdf",
    "epub": ".epub",
    "audio": ".audio",
    "video": ".video",
    "text": ".txt",
}


async def read_bounded(file: UploadFile) -> bytes:
    """Read at most MAX_UPLOAD_BYTES + 1 bytes and reject oversized payloads."""
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="上传文件超过本地 25 MB 限制")
    return content


def get_file_hash(content: bytes) -> str:
    """计算文件SHA256哈希"""
    return hashlib.sha256(content).hexdigest()


@router.post("/document")
async def upload_document(file: UploadFile = File(...)):
    """
    上传文档文件（PDF、EPUB、文本）
    """
    try:
        # 按本地上限读取，超限抛 413
        content = await read_bounded(file)

        # 验证文件类型
        if not file.content_type:
            raise HTTPException(status_code=400, detail="无法识别文件类型")

        # 检查是否为允许的类型
        allowed = False
        file_category = None
        for category, types in ALLOWED_EXTENSIONS.items():
            if file.content_type in types:
                allowed = True
                file_category = category
                break

        if not allowed:
            raise HTTPException(
                status_code=400,
                detail=f"不支持的文件类型: {file.content_type}"
            )

        # 计算文件哈希
        file_hash = get_file_hash(content)

        # 后缀由已校验的类型决定，不信任客户端文件名，避免后缀绕过。
        file_ext = SUFFIX_BY_CATEGORY[file_category]
        saved_path = UPLOAD_DIR / f"{file_hash}{file_ext}"

        # 避免重复上传
        if not saved_path.exists():
            with open(saved_path, "wb") as f:
                f.write(content)

        return {
            "success": True,
            "file_id": file_hash,
            "filename": file.filename,
            "size": len(content),
            "type": file_category,
            "content_type": file.content_type,
            "path": str(saved_path),
            "message": "文件上传成功"
        }

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"文件上传失败: {str(e)}"
        ) from e


@router.post("/media")
async def upload_media(file: UploadFile = File(...)):
    """
    上传媒体文件（音频、视频）
    """
    try:
        content = await read_bounded(file)

        # 验证媒体类型
        if not file.content_type:
            raise HTTPException(status_code=400, detail="无法识别文件类型")

        is_audio = any(file.content_type in types for types in [ALLOWED_EXTENSIONS["audio"]])
        is_video = any(file.content_type in types for types in [ALLOWED_EXTENSIONS["video"]])

        if not (is_audio or is_video):
            raise HTTPException(
                status_code=400,
                detail=f"不支持的媒体类型: {file.content_type}"
            )

        file_hash = get_file_hash(content)
        media_category = "audio" if is_audio else "video"
        file_ext = SUFFIX_BY_CATEGORY[media_category]
        saved_path = UPLOAD_DIR / f"{file_hash}{file_ext}"

        if not saved_path.exists():
            with open(saved_path, "wb") as f:
                f.write(content)

        return {
            "success": True,
            "file_id": file_hash,
            "filename": file.filename,
            "size": len(content),
            "type": media_category,
            "content_type": file.content_type,
            "path": str(saved_path),
            "message": "媒体文件上传成功"
        }

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"媒体上传失败: {str(e)}"
        ) from e


@router.post("/batch")
async def upload_batch(files: list[UploadFile] = File(...)):
    """
    批量上传文件
    """
    results = []

    for file in files:
        try:
            content = await read_bounded(file)
            file_hash = get_file_hash(content)
            saved_path = UPLOAD_DIR / f"{file_hash}.bin"

            if not saved_path.exists():
                with open(saved_path, "wb") as f:
                    f.write(content)

            results.append({
                "success": True,
                "filename": file.filename,
                "file_id": file_hash,
                "size": len(content)
            })
        except HTTPException as exc:
            results.append({
                "success": False,
                "filename": file.filename,
                "error": str(exc.detail)
            })
        except Exception as e:
            results.append({
                "success": False,
                "filename": file.filename,
                "error": str(e)
            })

    return {
        "total": len(files),
        "succeeded": sum(1 for r in results if r["success"]),
        "failed": sum(1 for r in results if not r["success"]),
        "results": results
    }


@router.get("/status/{file_id}")
async def get_upload_status(file_id: str):
    """
    检查文件是否已上传
    """
    # 精确按哈希前缀匹配，避免 glob 通配符或相邻哈希前缀误命中。
    matching_files = sorted(
        path for path in UPLOAD_DIR.iterdir()
        if path.is_file() and path.stem == file_id
    ) if UPLOAD_DIR.exists() else []

    if matching_files:
        file_path = matching_files[0]
        return {
            "exists": True,
            "file_id": file_id,
            "path": str(file_path),
            "size": file_path.stat().st_size
        }
    else:
        return {
            "exists": False,
            "file_id": file_id
        }
