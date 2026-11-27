"""Reports API — endpoints for viewing and generating reports."""

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_api_key
from app.database import get_db
from app.models.report import Report
from app.schemas.report import BulkDeleteRequest, ReportOut
from app.services import jobs

router = APIRouter(
    prefix="/api/v1/reports", tags=["reports"], dependencies=[Depends(require_api_key)]
)


@router.get("/", response_model=list[ReportOut])
async def list_reports(
    limit: int = 10,
    db: AsyncSession = Depends(get_db),
):
    """List recent reports, newest first."""
    result = await db.execute(
        select(Report).order_by(Report.created_at.desc(), Report.id.desc()).limit(limit)
    )
    return result.scalars().all()


@router.get("/{report_id}", response_model=ReportOut)
async def get_report(report_id: int, db: AsyncSession = Depends(get_db)):
    """Get a single report by ID."""
    result = await db.execute(select(Report).where(Report.id == report_id))
    report = result.scalar_one_or_none()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    return report


@router.post("/generate", status_code=202)
async def generate_report(background_tasks: BackgroundTasks):
    """Trigger report generation in the background.

    Returns immediately with 202 Accepted, or 409 if a report is already being generated.
    """
    if not jobs.try_start(jobs.REPORT):
        raise HTTPException(status_code=409, detail="Report generation is already running")
    background_tasks.add_task(jobs.execute, jobs.REPORT)
    return {"status": "accepted", "message": "Report generation started"}


@router.delete("/")
async def bulk_delete_reports(
    request: BulkDeleteRequest,
    db: AsyncSession = Depends(get_db)
):
    """Delete multiple reports by their IDs."""
    result = await db.execute(delete(Report).where(Report.id.in_(request.report_ids)))
    await db.commit()
    return {"status": "success", "deleted_count": result.rowcount}
