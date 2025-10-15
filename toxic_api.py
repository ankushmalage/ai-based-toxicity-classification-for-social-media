# -*- coding: utf-8 -*-
"""
A unified Flask API for advanced text analysis and conversational AI.

This application combines two AI models:
1. A deep text analyzer using RoBERTa for sentiment, toxicity, and intent.
2. An intent-based chatbot that uses the analyzer's output to generate contextual replies.

Endpoints:
- POST /analyze: Accepts {"text": "..."} for detailed analysis AND a suggested reply.
- POST /chat: Accepts {"message": "..."} for a single conversational reply.
"""
# ===================== 0. IMPORTS =====================
import re
import torch
from transformers import AutoTokenizer, AutoModelForSequenceClassification
from flask import Flask, request, jsonify
import random
# Scikit-learn is no longer needed for the chatbot's logic

# ===================== 1. DEEP TEXT ANALYZER (Script 1) =====================
class TextAnalyzer:
    """A class to handle all deep text analysis operations using RoBERTa."""

    def __init__(self, model_name="cardiffnlp/twitter-roberta-base-sentiment"):
        """Initializes the analyzer, loading the RoBERTa model and defining keywords."""
        print(f"Loading RoBERTa model: {model_name}...")
        self.tokenizer = AutoTokenizer.from_pretrained(model_name)
        self.model = AutoModelForSequenceClassification.from_pretrained(model_name)
        self.model.eval()  # Set the model to evaluation mode
        print("RoBERTa model loaded successfully.")

        # --- Keywords & Constants ---
        self.NEGATION_WORDS = ["not", "never", "no", "doesn't", "don't", "didn't", "can't", "cannot", "isn't", "aren't"]
        self.CONJUNCTIONS = ["but", "and", "however", "while", "although", "whereas", "because", "so"]
        self.STRONG_TOXIC = {
            "Threat": ["kill", "shoot", "stab", "eliminate", "exterminate", "murder"],
            "Hate Speech": ["hate", "racist", "discriminate", "nazi", "bigot"],
            "Offensive/Profane": ["fuck", "bitch", "asshole", "bastard", "slut", "cunt", "shit"],
            "Abusive/Insult": ["idiot", "stupid", "shut up", "dumb", "moron"]
        }
        self.MILD_NEGATIVE = {
            "Dislike": ["dislike", "annoy", "disapprove", "sucks", "awful", "terrible", "bad"]
        }
        self.IMPROVEMENT_KEYWORDS = {
            "Constructive Feedback": ["improve", "suggest", "recommend", "consider", "better", "quality", "work on"]
        }
        self.SELF_PRONOUNS = ["i", "me", "my", "mine", "myself"]
        self.OTHER_PRONOUNS = ["you", "your", "yours", "yourself", "u", "ur", "he", "she", "him", "her", "they", "them"]

    # --- Helper Methods ---
    def _contains_negation(self, keyword, text):
        pattern = r"(?:\b(?:{}))\b(?:\s+\w+){{0,3}}\s+\b{}\b".format("|".join(self.NEGATION_WORDS), re.escape(keyword))
        return re.search(pattern, text.lower()) is not None

    def _detect_direction(self, text_en):
        text_lower = text_en.lower()
        has_self = any(re.search(r"\b{}\b".format(p), text_lower) for p in self.SELF_PRONOUNS)
        has_other = any(re.search(r"\b{}\b".format(p), text_lower) for p in self.OTHER_PRONOUNS)

        if has_self and has_other: return "Personal"
        if has_other: return "Other-Directed"
        if has_self: return "Self-Directed"
        return "General"

    def _split_text_by_conjunctions(self, text):
        pattern = r'\s*\b(?:{})\b\s*'.format('|'.join(self.CONJUNCTIONS))
        clauses = re.split(pattern, text, flags=re.IGNORECASE)
        return [clause.strip() for clause in clauses if clause.strip()]

    # --- Core Analysis Methods ---
    def _analyze_clause(self, clause):
        """Analyzes a single clause using the priority-based classification system."""
        text_lower = clause.lower()
        direction = self._detect_direction(clause)
        opinion, subtype = None, "None"

        # Priority 1: Improvement
        for t_type, keywords in self.IMPROVEMENT_KEYWORDS.items():
            if opinion: break
            for kw in keywords:
                if re.search(r"\b{}\b".format(re.escape(kw)), text_lower) and not self._contains_negation(kw, text_lower):
                    opinion, subtype = "Improvement", t_type
                    break
        
        # Priority 2: Strong Toxic
        if not opinion:
            for t_type, keywords in self.STRONG_TOXIC.items():
                if opinion: break
                for kw in keywords:
                    if re.search(r"\b{}\b".format(re.escape(kw)), text_lower) and not self._contains_negation(kw, text_lower):
                        opinion, subtype = "Toxic", t_type
                        break

        # Priority 3: Mild Negative
        if not opinion:
            for t_type, keywords in self.MILD_NEGATIVE.items():
                if opinion: break
                for kw in keywords:
                    if re.search(r"\b{}\b".format(re.escape(kw)), text_lower) and not self._contains_negation(kw, text_lower):
                        opinion, subtype = "Negative", t_type
                        break

        # Priority 4: RoBERTa model fallback
        inputs = self.tokenizer(clause, return_tensors="pt", truncation=True, padding=True, max_length=512)
        with torch.no_grad():
            outputs = self.model(**inputs)

        probs = torch.nn.functional.softmax(outputs.logits, dim=-1).cpu().numpy()[0]
        scores = {
            "Positive": round(float(probs[2]) * 100, 2),
            "Negative": round(float(probs[0]) * 100, 2),
            "Neutral": round(float(probs[1]) * 100, 2)
        }

        if not opinion:
            if scores["Positive"] > 60 and scores["Positive"] > scores["Negative"]: opinion = "Positive"
            elif scores["Negative"] > 55: opinion = "Negative"
            else: opinion = "Neutral"

        return {"direction": direction, "opinion": opinion, "subtype": subtype, "model_scores": scores}

    def _get_overall_conclusion(self, breakdown):
        if not breakdown:
            return {"opinion": "Neutral", "direction": "General"}

        opinions = [item['classification']['opinion'] for item in breakdown]
        # Determine Final Opinion
        if "Toxic" in opinions: final_opinion = "Toxic"
        elif "Improvement" in opinions: final_opinion = "Improvement"
        else:
            non_neutral = {o for o in opinions if o != "Neutral"}
            if len(non_neutral) > 1: final_opinion = "Mixed"
            elif len(non_neutral) == 1: final_opinion = non_neutral.pop()
            else: final_opinion = "Neutral"

        # Determine Final Direction
        final_direction = "General"
        if final_opinion in ["Toxic", "Improvement"]:
            for item in breakdown:
                if item['classification']['opinion'] == final_opinion:
                    final_direction = item['classification']['direction']
                    break
        else:
            direction_weights = {}
            for item in breakdown:
                direction = item['classification']['direction']
                percentage = item['percentage']
                direction_weights[direction] = direction_weights.get(direction, 0) + percentage
            if direction_weights:
                final_direction = max(direction_weights, key=direction_weights.get)

        return {"opinion": final_opinion, "direction": final_direction}

    def analyze(self, text: str):
        """Public method to orchestrate the full text analysis process."""
        if not isinstance(text, str) or not text.strip():
            return {
                "original": text, "breakdown": [],
                "overall_conclusion": {"opinion": "Neutral", "direction": "General"}
            }

        clauses = self._split_text_by_conjunctions(text)
        total_words = len(text.split()) or 1
        analysis_breakdown = []

        for clause in clauses:
            clause_words = len(clause.split())
            if clause_words == 0: continue
            
            classification = self._analyze_clause(clause)
            percentage = round((clause_words / total_words) * 100, 2)
            
            analysis_breakdown.append({
                "clause": clause, "percentage": percentage,
                "classification": {k: v for k, v in classification.items() if k != 'model_scores'},
                "model_scores": classification["model_scores"]
            })

        current_total = sum(item['percentage'] for item in analysis_breakdown)
        if analysis_breakdown and current_total != 100.0:
            analysis_breakdown[-1]['percentage'] += round(100.0 - current_total, 2)

        conclusion = self._get_overall_conclusion(analysis_breakdown)
        return {"original": text, "breakdown": analysis_breakdown, "overall_conclusion": conclusion}


# ===================== 2. ANALYSIS-DRIVEN CHATBOT =====================
class Chatbot:
    """
    A class to generate replies based on detailed analysis from TextAnalyzer.
    It no longer needs its own ML models.
    """
    
    def __init__(self):
        """Sets up the chatbot by defining a map of responses."""
        print("Building the analysis-driven chatbot...")
        self._setup_responses()
        print("Chatbot setup complete!")

    def _setup_responses(self):
        """Creates a nuanced response map based on analysis conclusions."""
        self.opinion_to_intent_map = {
            "Positive": "compliment",
            "Negative": "negative_feedback",
            "Mixed": "mixed_opinion",
            "Toxic": "toxic_comment",
            "Improvement": "improvement_feedback",
            "Neutral": "default"
        }

        self.responses_map = {
            "compliment": [
                "Thank you so much! I'm glad you enjoyed it.",
                "That's great to hear! We appreciate the support.",
                "Awesome! Thanks for the kind words."
            ],
            "negative_feedback": [
                "I'm sorry to hear that. We appreciate your feedback and will take it into consideration.",
                "Thank you for sharing your perspective. We're always looking to improve.",
                "We understand your frustration and will look into the points you've raised."
            ],
            # ✨ --- NEW CATEGORY FOR MIXED FEEDBACK --- ✨
            "mixed_opinion": [
                "Thank you for the detailed feedback. It's helpful to know what you liked and what we can improve upon.",
                "We appreciate you sharing both the positives and the negatives. This helps us grow.",
                "Thanks for the balanced perspective. We'll take all your points into consideration."
            ],
            "toxic_comment": [
                "We aim to maintain a respectful community. This comment will be reviewed by our moderation team.",
                "Harassment or abusive language is not tolerated. Further violations may result in a ban."
            ],
            "improvement_feedback": [
                "That's a great suggestion! Thank you for helping us improve.",
                "We appreciate the constructive feedback and will share this with the team.",
                "Thanks for the recommendation! We're always looking for ways to get better."
            ],
            "default": [
                "Thanks for your comment!",
                "We appreciate you taking the time to write this.",
                "Noted, thank you for reaching out."
            ]
        }

    def get_reply(self, analysis_result: dict):
        """Generates a nuanced reply based on the overall conclusion from the analyzer."""
        # Get the final opinion from the detailed analysis
        overall_opinion = analysis_result.get("overall_conclusion", {}).get("opinion", "Neutral")

        # Map the overall opinion to an intent category
        intent = self.opinion_to_intent_map.get(overall_opinion, "default")
        
        # Get the list of possible responses
        possible_responses = self.responses_map.get(intent, self.responses_map["default"])

        # Return a random choice from the final list
        return random.choice(possible_responses)


# ===================== 3. FLASK APP SETUP =====================
app = Flask(__name__)

# Instantiate the AI models ONCE when the app starts.
print("Initializing AI services...")
analyzer = TextAnalyzer()
chatbot = Chatbot()
print("\n--- All AI services are ready. Starting Flask server. ---")


@app.route("/analyze", methods=["POST"])
def analyze_text_endpoint():
    """API endpoint for deep text analysis. Expects JSON: {"text": "..."}"""
    data = request.get_json()

    if not data or "text" not in data or not data["text"].strip():
        return jsonify({"error": "The 'text' field is required and cannot be empty."}), 400

    try:
        text_to_analyze = data["text"]
        
        # Step 1: Get the detailed analysis from the TextAnalyzer
        analysis_result = analyzer.analyze(text_to_analyze)
        
        # Step 2: Get a suggested reply from the Chatbot using the analysis result
        suggested_reply = chatbot.get_reply(analysis_result)
        
        # Step 3: Add the reply to the result dictionary
        analysis_result["suggested_reply"] = suggested_reply
        
        return jsonify(analysis_result)

    except Exception as e:
        app.logger.error(f"An internal error occurred during analysis: {e}")
        return jsonify({"error": "An internal server error occurred."}), 500

@app.route("/chat", methods=["POST"])
def chat_endpoint():
    """API endpoint for the chatbot. Expects JSON: {"message": "..."}"""
    data = request.get_json()

    if not data or "message" not in data or not data["message"].strip():
        return jsonify({"error": "The 'message' field is required and cannot be empty."}), 400

    try:
        user_message = data["message"]
        
        # ✨ --- THIS IS THE NEW, SMARTER LOGIC --- ✨
        # Step 1: First, analyze the message to understand its nuances
        analysis_result = analyzer.analyze(user_message)
        
        # Step 2: Then, generate a reply based on that deep analysis
        ai_response = chatbot.get_reply(analysis_result)
        
        return jsonify({"reply": ai_response})
    except Exception as e:
        app.logger.error(f"An internal error occurred in chat: {e}")
        return jsonify({"error": "An internal server error occurred."}), 500


# ===================== 4. MAIN EXECUTION BLOCK =====================
if __name__ == "__main__":
    app.run(host='0.0.0.0', port=5000, debug=False)