"""Typed API errors: a stable code and a plain-language message."""
from __future__ import annotations


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict | None = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details or {}


# Codes used across the service (documented in docs/API.md):
# unauthorized, not_found, validation_error, unsupported_format, unsupported_scan, file_too_large,
# metadata_missing, stale_plan, active_job_conflict, idempotency_conflict, queue_full,
# limit_reached, worker_offline, not_ready, partial_export_requires_choice, nothing_to_export
