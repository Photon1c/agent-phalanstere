python3 -m venv reflection-quickstart
source reflection-quickstart/bin/activate
pip install --quiet openai
export REFLECTION_API_KEY='eyJhbGciOiJFUzI1NiIsImtpZCI6ImFwaS10b2tlbi1qd3QiLCJ0eXAiOiJyZWZsZWN0aW9uLWFwaStqd3QifQ.eyJpc3MiOiJyZWZsZWN0aW9uYWktZXh0ZXJuYWwtYXBpLWZvdW5kYXRpb24vcHJvZHVjdGlvbi9hcGktdG9rZW5zIiwiYXVkIjpbInJlZmxlY3Rpb24tYXBpIl0sImV4cCI6MTgzMDMyNjQwMCwiaWF0IjoxNzk4NzcyMDI1LCJqdGkiOiI4YWU4MWUzNy0xYmZmLTQyOTEtOWU4My0xMDQ4ZmNiYTZiYjIiLCJvcmdfaWQiOiI0Y2M0ZTcwNS02NDBhLTQ0YTAtODk4Mi0yMzk2OTIwZmUzNzYiLCJwcm9qZWN0X2lkIjoiOGZiNjgwMjktMThiOS00ZDdjLTk4NWQtNzIzMTA1MGUxOGU4IiwidXNlcl9pZCI6ImEwMjVlODY1LWUxMmItNDI1Yy1hZWM3LTRkZDJjMjc1ZDFkYiJ9.qPtRUU8h5Q_JrkP_dCmaYsD_PzBSL-JOSQQZc_J7EOhn7jhzVFVTvKFyS3rrnXdDjlDOhjzHRAChKfcazLlg-A'
python3 - <<'EOF'
import os
from openai import OpenAI

client = OpenAI(
    base_url="https://api.reflection.ai/openai/v1",
    api_key=os.environ["REFLECTION_API_KEY"],
)

stream = client.chat.completions.create(
    model="Beam-1.0-501B-A23B",
    messages=[{
      "role": "user",
      "content": "How many Rs in \"strawberry\"?"
    }],
    stream=True,
)
for chunk in stream:
    print(chunk.choices[0].delta)
EOF
