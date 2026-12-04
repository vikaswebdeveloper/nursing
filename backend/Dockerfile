FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends git curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
# Semgrep gets its own virtualenv (its pinned dependencies conflict with the app's).
RUN python -m venv /opt/semgrep && /opt/semgrep/bin/pip install -q semgrep==1.185.0 \
    && ln -s /opt/semgrep/bin/semgrep /usr/local/bin/semgrep
# Gitleaks and OSV-Scanner: download the release binaries and verify their checksums.
RUN set -e; cd /tmp; \
    curl -fsSL -o g.tgz https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz; \
    curl -fsSL -o g.sum https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_checksums.txt; \
    grep gitleaks_8.30.1_linux_x64.tar.gz g.sum | sed 's/ .*/  g.tgz/' | sha256sum -c -; \
    tar xzf g.tgz gitleaks && mv gitleaks /usr/local/bin/; \
    curl -fsSL -o osv https://github.com/google/osv-scanner/releases/download/v2.7.1/osv-scanner_linux_amd64; \
    curl -fsSL -o o.sum https://github.com/google/osv-scanner/releases/download/v2.7.1/osv-scanner_SHA256SUMS; \
    grep 'osv-scanner_linux_amd64$' o.sum | sed 's/ .*/  osv/' | sha256sum -c -; \
    install -m755 osv /usr/local/bin/osv-scanner; rm -f /tmp/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
RUN chmod +x docker-entrypoint.sh && useradd -m app && mkdir -p /app/workspace && chown -R app /app
USER app
EXPOSE 8000
ENTRYPOINT ["./docker-entrypoint.sh"]
