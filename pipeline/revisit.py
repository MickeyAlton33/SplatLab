"""Detect non-adjacent revisits using a local binary visual vocabulary, verify with SIFT and two-view geometry."""

import sqlite3

import numpy as np
import scipy.sparse as sparse


def candidates(db, images):
    with sqlite3.connect(db.as_uri() + "?mode=ro", uri=True) as sql:
        rows = sql.execute(
            "select name, rows, cols,data from images join descriptors using(image_id) order by name"
        ).fetchall()
    rng = np.random.default_rng(153)
    assert len(rows) == len(list(images.glob("*.jpg")))
    names = [r[0] for r in rows]
    features = []
    for n, r, c, data in rows:
        desc = (
            np.frombuffer(data, np.uint8).reshape(r, c)
            if r
            else np.zeros((0, 128), np.uint8)
        )
        features.append(desc[np.sort(rng.choice(r, min(1600, r), replace=False))])
    del rows
    X = np.vstack(features)
    if X.shape[0] < 1000 or len(names) < 19:
        return []
    sample = X[::17].astype("f")
    mean = sample.mean(0)
    u, w = np.linalg.eigh(np.cov(sample.T))
    norm = w @ np.diag(1 / np.sqrt(u + 280))
    bits = 18
    tables = 7
    proj = (norm @ rng.standard_normal((128, bits * tables))).astype("f")
    pwr = (1 << np.arange(bits)).astype("i")
    words = np.empty((len(X), tables), np.int32)
    for b in range(0, len(X), 24000):
        tmp = ((X[b : b + 24000] - mean) @ proj > 0).reshape(-1, tables, bits)
        words[b : b + len(tmp)] = tmp.astype("i") @ pwr
    rows = np.repeat(np.arange(len(features)), list(map(len, features)))
    score = np.zeros((len(names), len(names)))
    for i in range(tables):
        C = sparse.csr_matrix(
            (np.ones(len(rows), "f"), (rows, words[:, i])), shape=(len(names), 2**bits)
        )
        counts = np.asarray((C > 0).sum(axis=0)).ravel()
        C.data[:] = np.log((len(names) + 1) / (1 + counts[C.indices]))
        C.data[counts[C.indices] > 150] = 0
        C.eliminate_zeros()
        m = (C @ C.T).toarray()
        score += m
    score = score / np.sqrt(np.outer(score.diagonal() + 1, score.diagonal() + 1))
    pairs = set()
    for i, n in enumerate(names):
        s = score[i].copy()
        s[max(0, i - 14) : i + 15] = 0
        # Space out each proposal in time. Prioritize high overlap on wider baselines.
        for j in range(4 if i % 3 == 0 else 1):
            k = int(np.argmax(s))
            if s[k] < 0.052:
                break
            pairs.add(tuple(sorted([n, names[k]])))
            s[max(0, k - 12) : k + 13] = 0
        if i % 3 == 0:
            for off in [10, 18]:
                if i + off < len(names):
                    pairs.add((n, names[i + off]))
    return sorted(pairs)
