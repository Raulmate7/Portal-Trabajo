"""Wrapper unificado hacia index_new_jobs.py para envíos exclusivos a IndexNow (M07-050)."""

from index_new_jobs import index_new_jobs


def submit_index_now():
    print("===============================================")
    print("🚀 INICIANDO INDEXNOW UNIFICADO (BING & SEZNAM)")
    index_new_jobs(indexnow_only=True)
    print("===============================================")


if __name__ == "__main__":
    submit_index_now()
