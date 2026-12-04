from .types import CandidateFinding

DEMO_FINDINGS = [
    CandidateFinding(
        kind="security",
        severity="critical",
        title="[DEMO] SQL injection in user search",
        file_path="app/db/users.py",
        line=42,
        description="The search term from the query string is inserted into the SQL with an f-string, so an "
        "attacker can change the query and read other users' data.",
        evidence='cursor.execute(f"SELECT * FROM users WHERE name LIKE \'%{term}%\'")',
        verifier_notes="Confirmed: `term` comes straight from request.args with no parameterisation.",
    ),
    CandidateFinding(
        kind="security",
        severity="high",
        title="[DEMO] Hardcoded API secret",
        file_path="config/settings.py",
        line=12,
        description="A live-looking secret key is committed in source code, so anyone with repo access can use it.",
        evidence='STRIPE_SECRET = "sk_live_..."',
        verifier_notes="Confirmed: value is used directly by the payments client.",
    ),
    CandidateFinding(
        kind="bug",
        severity="medium",
        title="[DEMO] Off-by-one drops the last page of results",
        file_path="app/utils/pagination.py",
        line=18,
        description="`range(1, total_pages)` stops one page early, so the final page is never returned.",
        evidence="for page in range(1, total_pages):",
        verifier_notes="Confirmed: total_pages is 1-based and inclusive.",
    ),
    CandidateFinding(
        kind="bug",
        severity="low",
        title="[DEMO] Crash when profile has no avatar",
        file_path="app/views/profile.py",
        line=77,
        description="`user.avatar.url` is read without checking for None, causing a 500 error for new users.",
        evidence="avatar_url = user.avatar.url",
        verifier_notes="Confirmed: avatar is nullable in the model.",
    ),
]

DEMO_FIXES = {
    "app/db/users.py": (
        "Root cause: user input was formatted directly into SQL. The fix uses a parameterised query so the "
        "database driver escapes the value.",
        """--- a/app/db/users.py
+++ b/app/db/users.py
@@ -40,3 +40,3 @@
 def search_users(cursor, term):
-    cursor.execute(f"SELECT * FROM users WHERE name LIKE '%{term}%'")
+    cursor.execute("SELECT * FROM users WHERE name LIKE %s", (f"%{term}%",))
     return cursor.fetchall()
""",
    ),
    "config/settings.py": (
        "Root cause: a secret was committed to the repository. The fix reads it from an environment variable. "
        "You must also rotate the leaked key — removing it from code doesn't revoke it.",
        """--- a/config/settings.py
+++ b/config/settings.py
@@ -10,3 +10,3 @@
 import os
-STRIPE_SECRET = "sk_live_..."
+STRIPE_SECRET = os.environ["STRIPE_SECRET"]
""",
    ),
    "app/utils/pagination.py": (
        "Root cause: Python's range() excludes its end value. The fix makes the range inclusive of the last page.",
        """--- a/app/utils/pagination.py
+++ b/app/utils/pagination.py
@@ -17,2 +17,2 @@
-    for page in range(1, total_pages):
+    for page in range(1, total_pages + 1):
         yield fetch_page(page)
""",
    ),
    "app/views/profile.py": (
        "Root cause: avatar can be None for new users. The fix falls back to a default image.",
        """--- a/app/views/profile.py
+++ b/app/views/profile.py
@@ -76,2 +76,2 @@
-    avatar_url = user.avatar.url
+    avatar_url = user.avatar.url if user.avatar else DEFAULT_AVATAR_URL
""",
    ),
}

DEMO_TEST = """--- /dev/null
+++ b/tests/test_demo_regression.py
@@ -0,0 +1,10 @@
+# [DEMO] Step-wise regression tests written by the Tester agent.
+from app.db.users import search_users
+
+
+def test_search_term_is_not_executed_as_sql(fake_cursor):
+    search_users(fake_cursor, "x' OR '1'='1")
+
+
+def test_search_term_is_passed_as_a_parameter(fake_cursor):
+    search_users(fake_cursor, "alice")
"""

DEMO_STAGES = [
    {"stage": "[DEMO] A quote in the search term can't change the SQL",
     "test": "test_search_term_is_not_executed_as_sql", "file": "tests/test_demo_regression.py"},
    {"stage": "[DEMO] The search term reaches the database as a bound parameter",
     "test": "test_search_term_is_passed_as_a_parameter", "file": "tests/test_demo_regression.py"},
]
