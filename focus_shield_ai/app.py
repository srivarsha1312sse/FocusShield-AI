from flask import Flask, request, jsonify
from flask_cors import CORS
import logging
from dotenv import load_dotenv
import os
import hmac
import json
import os
import re
from groq import Groq

load_dotenv()

# Initialize Groq client
groq_client = Groq(api_key=os.environ.get("GROQ_API_KEY"))
GROQ_MODEL = os.environ.get("GROQ_MODEL", "openai/gpt-oss-20b")
GROQ_FALLBACK_MODELS = [
    m.strip()
    for m in os.environ.get(
        "GROQ_FALLBACK_MODELS",
        "openai/gpt-oss-120b,qwen/qwen3.8-27b,openai/gpt-oss-safeguard-20b"
    ).split(",")
    if m.strip()
]
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.environ.get("ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
    if o.strip()
]
AI_SERVICE_SECRET = os.environ.get("AI_SERVICE_SECRET", "").strip()

app = Flask(__name__)
CORS(app, origins=ALLOWED_ORIGINS)

# Configure basic logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')


@app.before_request
def verify_ai_service_secret():
    if request.method == 'OPTIONS' or request.path == '/health':
        return None
    if AI_SERVICE_SECRET:
        provided = request.headers.get("X-AI-Secret", "")
        if not hmac.compare_digest(provided, AI_SERVICE_SECRET):
            return jsonify({"success": False, "error": "Unauthorized AI service request"}), 401
    return None


def call_groq_with_fallback(messages, temperature=0.5):
    models_to_try = [GROQ_MODEL]
    for fb in GROQ_FALLBACK_MODELS:
        if fb not in models_to_try:
            models_to_try.append(fb)

    last_error = None
    for idx, model_name in enumerate(models_to_try):
        try:
            return groq_client.chat.completions.create(
                messages=messages,
                model=model_name,
                temperature=temperature,
            )
        except Exception as err:
            last_error = err
            err_text = str(err).lower()
            is_rate_limit = "429" in err_text or "rate_limit" in err_text or "rate limit" in err_text
            if is_rate_limit and idx < len(models_to_try) - 1:
                logging.warning(
                    f"Groq model '{model_name}' hit rate limit (429); falling back to '{models_to_try[idx + 1]}'"
                )
                continue
            raise
    raise last_error


@app.route('/health', methods=['GET'])
def health_check():
    return jsonify({
        "status": "healthy",
        "service": "focus_shield_ai",
        "model": GROQ_MODEL,
        "fallback_models": GROQ_FALLBACK_MODELS
    }), 200

@app.route('/predict', methods=['POST'])
def predict_relapse():
    """
    Predicts burnout or social media relapse risk based on focus session history.
    Expected JSON Payload:
    {
        "total_sessions": int,
        "avg_duration_mins": float,
        "total_distractions": int,
        "abandoned_rate": float (0.0 to 1.0)
    }
    """
    try:
        data = request.get_json(silent=True)
        if not data or not isinstance(data, dict):
            return jsonify({"success": False, "error": "Invalid or missing JSON payload"}), 400

        try:
            total_sessions = int(data.get('total_sessions', 0))
            avg_duration_mins = float(data.get('avg_duration_mins', 0.0))
            total_distractions = int(data.get('total_distractions', 0))
            abandoned_rate = float(data.get('abandoned_rate', 0.0))
        except (TypeError, ValueError):
            return jsonify({"success": False, "error": "Prediction metrics must be numeric"}), 400

        if total_sessions < 0 or avg_duration_mins < 0 or total_distractions < 0 or not (0.0 <= abandoned_rate <= 1.0):
            return jsonify({"success": False, "error": "Prediction metrics out of valid range"}), 400

        logging.info(f"Received prediction request: {data}")

        if total_sessions < 3:
            burnout_risk_score = 0.0
            prediction_label = "Insufficient Data"
            recommendation = "Complete at least 3 focus sessions to generate accurate flow predictions."
        else:
            prompt = f"""
            Analyze the following focus session data and predict the burnout or relapse risk.
            Data:
            - Total Sessions: {total_sessions}
            - Average Duration: {avg_duration_mins} minutes
            - Total Distractions: {total_distractions}
            - Abandoned Rate: {abandoned_rate}
            
            Respond ONLY with a valid JSON object matching this exact schema. Do not include markdown like ```json:
            {{
                "burnout_risk_score": float (0 to 100),
                "prediction_label": string (e.g., "High Risk of Relapse", "Optimal Flow State", "Moderate Interruption"),
                "recommendation": string (actionable advice for the user)
            }}
            """

            chat_completion = call_groq_with_fallback(
                messages=[
                    {
                        "role": "system",
                        "content": "You are an AI focus coach. Output only raw valid JSON without markdown wrapping."
                    },
                    {
                        "role": "user",
                        "content": prompt,
                    }
                ],
                temperature=0.5,
            )

            response_content = (chat_completion.choices[0].message.content or "").strip()
            if "```" in response_content:
                match = re.search(r"\{.*\}", response_content, re.DOTALL)
                if match:
                    response_content = match.group(0)

            llm_response = json.loads(response_content)
            
            burnout_risk_score = float(llm_response.get("burnout_risk_score", 0.0))
            prediction_label = llm_response.get("prediction_label", "Unknown")
            recommendation = llm_response.get("recommendation", "No recommendation provided.")

        response_payload = {
            "success": True,
            "burnout_risk_score": burnout_risk_score,
            "prediction_label": prediction_label,
            "recommendation": recommendation
        }

        logging.info(f"Generated Prediction: {response_payload}")
        return jsonify(response_payload), 200

    except Exception as e:
        logging.error(f"Prediction Engine Error: {str(e)}")
        return jsonify({"success": False, "error": "Internal AI Processing Error"}), 500

@app.route('/chat', methods=['POST'])
def chat_with_coach():
    """
    AI Coach Chat endpoint.
    Expected JSON Payload:
    {
        "system_prompt": string,
        "message": string
    }
    """
    try:
        data = request.get_json(silent=True)
        if not data or not isinstance(data, dict):
            return jsonify({"error": "No JSON payload provided"}), 400

        system_prompt = data.get('system_prompt', "You are a helpful AI focus coach.")
        message = data.get('message', "")
        if not isinstance(message, str) or not message.strip():
            return jsonify({"error": "Message cannot be empty"}), 400
        message = message.strip()

        logging.info(f"Received chat request: {message[:50]}...")

        chat_completion = call_groq_with_fallback(
            messages=[
                {
                    "role": "system",
                    "content": system_prompt
                },
                {
                    "role": "user",
                    "content": message,
                }
            ],
            temperature=0.7,
        )

        reply = chat_completion.choices[0].message.content

        return jsonify({"reply": reply}), 200

    except Exception as e:
        logging.error(f"Chat Engine Error: {str(e)}")
        return jsonify({"error": "Internal Chat Processing Error"}), 500

@app.route('/insights', methods=['POST'])
def generate_insights():
    """
    AI Dashboard Insights endpoint.
    Expected JSON Payload:
    {
        "focus_streak": int,
        "screen_time_hours": float,
        "sessions_completed": int
    }
    """
    try:
        data = request.get_json() or {}
        focus_streak = data.get('focus_streak', 0)
        screen_time = data.get('screen_time_hours', 0.0)
        sessions_completed = data.get('sessions_completed', 0)

        prompt = f"""
        Analyze the user's data and provide exactly 3 actionable productivity insights.
        Data:
        - Focus Streak: {focus_streak} days
        - Screen Time Today: {screen_time} hours
        - Sessions Completed: {sessions_completed}

        Respond ONLY with a valid JSON array of exactly 3 objects matching this exact schema:
        [
            {{
                "icon": "String (a single emoji like 🧠, ⚠️, 📈, 📱)",
                "iconColorHex": "String (e.g., '#4EEBFE' for good, '#FF9100' for warning, '#00E676' for success)",
                "title": "String (short title)",
                "description": "String (1-2 sentences of insight)"
            }},
            ...
        ]
        """

        chat_completion = call_groq_with_fallback(
            messages=[
                {"role": "system", "content": "You are a concise AI productivity coach. Output only raw valid JSON without markdown wrapping."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.7,
        )

        response_content = (chat_completion.choices[0].message.content or "").strip()
        if "```" in response_content:
            match = re.search(r"\[.*\]", response_content, re.DOTALL)
            if match:
                response_content = match.group(0)

        insights = json.loads(response_content)
        return jsonify({"success": True, "insights": insights}), 200

    except Exception as e:
        logging.error(f"Insights Engine Error: {str(e)}")
        fallback = [
            {"icon": "🧠", "iconColorHex": "#4EEBFE", "title": "System Default", "description": "Unable to reach AI for personalized insights."},
            {"icon": "⚠️", "iconColorHex": "#FF9100", "title": "Distraction Pattern", "description": "Consider blocking distracting apps during work hours."},
            {"icon": "📈", "iconColorHex": "#00E676", "title": "Consistent Routine", "description": "Building a consistent focus routine yields the best results."}
        ]
        return jsonify({"success": False, "insights": fallback, "message": "AI insights temporarily unavailable."}), 200

if __name__ == '__main__':
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "5001"))
    # Disable interactive Werkzeug debugger in all environments
    app.run(host=host, port=port, debug=False)
