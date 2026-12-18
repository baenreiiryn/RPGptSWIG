"""Resume local translation and illustration batches. No network publication."""
import json, pathlib, subprocess, sys, time
ROOT=pathlib.Path(__file__).resolve().parents[1]
WORK=ROOT/".srd2-local"
def run(*args): subprocess.run(list(args),cwd=ROOT,check=True)
def load(p):return json.loads((WORK/p).read_text(encoding="utf-8"))
def stats():
    q=load("queue.json"); c=load("translations.json")
    return len(q),sum(r["entry"]["id"] in c for r in q)
def main():
    # Finish queued artwork from the previous checkpoint first.
    run(sys.executable,"-u","scripts/generate-srd2-local-art.py","--only-translated")
    stagnant=0
    for _ in range(40):
        total,before=stats()
        if before>=total:break
        print("BATCH START",before,total,flush=True)
        run(sys.executable,"-u","scripts/prepare-srd2-local.py","--limit","30")
        # Only release the model used by this specific pipeline.
        subprocess.run(["ollama","stop","huihui-qwen3.5-9b-abliterated.q5_k_m:latest"],cwd=ROOT,check=False)
        total,after=stats()
        run(sys.executable,"-u","scripts/generate-srd2-local-art.py","--only-translated")
        stagnant=stagnant+1 if after==before else 0
        if stagnant>=2:break
    total,done=stats()
    q=load("queue.json"); c=load("translations.json")
    old={e["id"]:e for e in load("base.json")["entries"]}
    artroot=ROOT/"public/compendium/daggerheart/srd2"
    needs=[r for r in q if not (r["entry"]["id"] in old and old[r["entry"]["id"]].get("sourceId")==r["entry"]["sourceId"] and old[r["entry"]["id"]].get("art"))]
    actual=sum((artroot/(r["entry"]["id"]+".webp")).is_file() for r in needs)
    applied={r["entry"]["id"]:r["entry"] for r in load("overlay.json")["entries"]}
    report={"expected":total,"translated":done,"artworkExpected":len(needs),"artworkGenerated":actual,"missingTranslations":[r["entry"]["sourceId"] for r in q if r["entry"]["id"] not in c],"englishNamesForReview":[r["entry"]["sourceId"] for r in q if r["entry"]["id"] in applied and applied[r["entry"]["id"]]["name"]==r["entry"]["sourceId"] and r["entry"]["id"] not in old]}
    (WORK/"report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    print("FINAL REPORT",json.dumps(report,ensure_ascii=False),flush=True)
    run("node","--test","--test-concurrency=1","scripts/import-daggerheart-*.test.mjs","scripts/compendium-grouping.test.mjs")
    if done<total or actual<len(needs):raise RuntimeError("Incomplete entries; review report.json and resume")
if __name__=="__main__":main()
