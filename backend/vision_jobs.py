"""A bounded in-memory job queue so proxy timeouts do not interrupt visual review."""
import asyncio
import time
import uuid

from ai_provider import AIError
from ai_vision import plan_visual_photos

class VisionJobs:
    def __init__(self, ttl=1800, max_records=20):
        self.ttl=ttl
        self.max_records=max_records
        self.jobs={}

    def _prune(self):
        now=time.monotonic()
        self.jobs={key:job for key,job in self.jobs.items()
                   if job["status"]=="running" or now-job["updated"]<self.ttl}
    def _reserve(self):
        while len(self.jobs)>=self.max_records:
            done=[key for key,job in self.jobs.items() if job["status"]!="running"]
            if not done:
                break
            self.jobs.pop(min(done,key=lambda key:self.jobs[key]["updated"]))

    def start(self,req,load_assets,fetch_photo):
        self._prune()
        if any(not job["task"].done() for job in self.jobs.values()):
            raise RuntimeError("Visual planning is already running")
        self._reserve()
        key=uuid.uuid4().hex
        job={"status":"running","stage":"loading","done":0,"total":0,"failed":0,"updated":time.monotonic()}
        self.jobs[key]=job
        def progress(**values):
            job.update(values,updated=time.monotonic())
        async def run():
            try:
                assets=await load_assets(req.album_id)
                result=await plan_visual_photos(req,assets,fetch_photo,progress)
                progress(status="complete",result=result)
            except asyncio.CancelledError:
                progress(status="cancelled")
                raise
            except AIError as error:
                progress(status="error",reason=error.reason)
            except ValueError:
                progress(status="error",error="No eligible photos or invalid model response.")
            except Exception:
                progress(status="error",error="Visual planning failed. Check photo access.")
        job["task"]=asyncio.create_task(run())
        return key

    def get(self,key):
        self._prune()
        job=self.jobs.get(key)
        if job is None:
            return None
        return {k:v for k,v in job.items() if k not in ("task","updated")}

    def cancel(self,key):
        job=self.jobs.get(key)
        if job is None:
            return False
        if job["status"]=="running":
            job["task"].cancel()
            job.update(status="cancelled",updated=time.monotonic())
        return True
