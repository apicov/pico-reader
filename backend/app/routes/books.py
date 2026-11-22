"""Books added from the app by any reader (into the shared library). The reader who added a book, or an admin,
may change or delete it; every change is kept in the books' history."""

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import assets, categories
from app import library_service as books
from app.auth import Reader, get_current_reader
from app.db import get_db

router = APIRouter(prefix="/api", tags=["books"])


class BookUpload(BaseModel):
    id: str | None = None  # an existing book: add or replace its files
    title: str = Field(min_length=1, max_length=300)
    author: str = Field(default="", max_length=300)
    language: str = Field(pattern=r"^[a-z]{2,3}$")
    files: dict[str, assets.FileInfo]
    category_id: int | None = None  # chosen by the reader: the AI won't pick one for this book


class CategoryIn(BaseModel):
    category_id: int | None
    category2_id: int | None = None


class Categorized(BaseModel):
    category: str  # its path
    second: str | None
    reason: str


class Reindexed(BaseModel):
    job: int | None  # None: the index is current


class HistoryEvent(BaseModel):
    id: int
    book_id: str
    title: str
    action: str
    actor: str
    details: dict
    created_at: datetime


class HistoryPage(BaseModel):
    events: list[HistoryEvent]
    total: int


class IndexJob(BaseModel):
    id: int
    book_id: str
    title: str
    status: str
    error: str
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None
    position: int | None = None  # in the queue; only for a queued job


@router.post("/books", response_model=assets.UploadStarted)
def upload(body: BookUpload, reader: Reader = Depends(get_current_reader), db: Session = Depends(get_db)):
    categories.check(db, body.category_id)
    started = books.start_upload(db, reader, body.id, body.title, body.author, body.language, body.files)
    if body.category_id is not None:
        categories.set_book(db, started["id"], body.category_id, None, "reader")
        db.commit()
    return started


@router.put("/books/{book_id}/category", status_code=204)
def set_category(book_id: str, body: CategoryIn, reader: Reader = Depends(get_current_reader), db: Session = Depends(get_db)):
    """The uploader's or an admin's choice; the AI never overwrites it. No category: the AI may pick one again."""
    books.owned(db, reader, book_id)
    categories.check(db, body.category_id)
    categories.check(db, body.category2_id)
    categories.set_book(db, book_id, body.category_id, body.category2_id if body.category_id else None, "reader")
    db.commit()


@router.post("/books/{book_id}/categorize", response_model=Categorized)
def categorize(book_id: str, reader: Reader = Depends(get_current_reader), db: Session = Depends(get_db)):
    """Ask the AI again (replaces a category chosen by hand)."""
    books.owned(db, reader, book_id)
    db.execute(text("UPDATE books SET category_source = NULL WHERE id = :b"), {"b": book_id})
    db.commit()
    result = categories.classify(db, book_id, force=True)
    if result is None:
        raise HTTPException(422, "The AI couldn't place this book (is it indexed yet?)")
    return result


@router.post("/books/{book_id}/commit", response_model=assets.Committed)
def commit(book_id: str, reader: Reader = Depends(get_current_reader), db: Session = Depends(get_db)):
    return {"id": book_id, "files": assets.public_files(books.commit_upload(db, reader, book_id))}


@router.delete("/books/{book_id}", status_code=204)
def delete(book_id: str, reader: Reader = Depends(get_current_reader), db: Session = Depends(get_db)):
    books.delete_book(db, reader, book_id)


@router.post("/books/{book_id}/reindex", response_model=Reindexed)
def reindex(book_id: str, reader: Reader = Depends(get_current_reader), db: Session = Depends(get_db)):
    row = books.owned(db, reader, book_id)
    job = books.queue_index(db, book_id, reader.email, force=True)
    if job:
        books.record(db, book_id, row.title, "reindexed", reader.email, {"job": job})
        db.commit()
    return {"job": job}


@router.get("/books/history", response_model=HistoryPage)
def history(days: int = Query(365, ge=1, le=3650), limit: int = Query(20, ge=1, le=300), offset: int = Query(0, ge=0),
            reader: Reader = Depends(get_current_reader), db: Session = Depends(get_db)):
    return books.history(db, reader, days, limit, offset)


@router.get("/index-jobs", response_model=list[IndexJob], response_model_exclude_unset=True)
def index_jobs(_: Reader = Depends(get_current_reader), db: Session = Depends(get_db)):
    return books.queue_status(db)
