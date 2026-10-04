# Runs Code Tutor Python steps the way the tool does: the code, then each check in the same globals.
import io, json, sys, contextlib, traceback

def run(code, tests):
    g = {"__name__": "__main__", "__code": code}
    out = io.StringIO()
    try:
        with contextlib.redirect_stdout(out):
            exec(compile(code, "main.py", "exec"), g)
    except Exception as e:
        return [f"code: {type(e).__name__}: {e}"] * len(tests)
    results = []
    for t in tests:
        g["__out"] = out.getvalue()
        try:
            with contextlib.redirect_stdout(out):
                exec(compile(t, "check.py", "exec"), g)
            results.append(None)
        except Exception as e:
            results.append(f"{type(e).__name__}: {e}")
    return results

jobs = json.load(sys.stdin)
print(json.dumps([run(j["code"], j["tests"]) for j in jobs]))
