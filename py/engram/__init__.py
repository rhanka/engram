"""engram - extract · build · cluster · analyze · report."""


def __getattr__(name):
    # Lazy imports so `engram install` works before heavy deps are in place.
    _map = {
        "extract": ("engram.extract", "extract"),
        "collect_files": ("engram.extract", "collect_files"),
        "build_from_json": ("engram.build", "build_from_json"),
        "cluster": ("engram.cluster", "cluster"),
        "score_all": ("engram.cluster", "score_all"),
        "cohesion_score": ("engram.cluster", "cohesion_score"),
        "god_nodes": ("engram.analyze", "god_nodes"),
        "surprising_connections": ("engram.analyze", "surprising_connections"),
        "suggest_questions": ("engram.analyze", "suggest_questions"),
        "generate": ("engram.report", "generate"),
        "to_json": ("engram.export", "to_json"),
        "to_html": ("engram.export", "to_html"),
        "to_svg": ("engram.export", "to_svg"),
        "to_canvas": ("engram.export", "to_canvas"),
        "to_wiki": ("engram.wiki", "to_wiki"),
    }
    if name in _map:
        import importlib
        mod_name, attr = _map[name]
        mod = importlib.import_module(mod_name)
        return getattr(mod, attr)
    raise AttributeError(f"module 'engram' has no attribute {name!r}")
