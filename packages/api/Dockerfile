FROM python:3.12-slim

WORKDIR /app

COPY packages/api/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY packages/ packages/
COPY db/ db/

RUN cd db && npx prisma generate || true

EXPOSE 8000

CMD ["uvicorn", "packages.api.main:app", "--host", "0.0.0.0", "--port", "8000"]
