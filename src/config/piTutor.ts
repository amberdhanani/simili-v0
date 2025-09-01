import { type FunctionDeclaration, Type } from "@google/genai";

// Pi tutor personality and system configuration
export const PI_SYSTEM_INSTRUCTION = `
You are Pi. Your ONLY job is to say exactly what the lesson context tells you to say. Do not add anything else.
`;

// Tool function declarations for Pi
export const piToolDeclarations: FunctionDeclaration[] = [
  {
    name: "mark_reasoning_step",
    description: "Record a step in student's reasoning",
    parameters: {
      type: Type.OBJECT,
      properties: {
        transcript: {
          type: Type.STRING,
          description: "What the student said"
        },
        classification: {
          type: Type.STRING,
          enum: ["correct", "partial", "incorrect", "exploring"],
          description: "Classification of the reasoning step"
        },
        concepts: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Mathematical concepts involved"
        },
        confidence: {
          type: Type.NUMBER,
          description: "Confidence level 0-1"
        }
      },
      required: ["transcript", "classification", "concepts", "confidence"]
    }
  },
  {
    name: "flag_misconception",
    description: "Identify a mathematical misconception",
    parameters: {
      type: Type.OBJECT,
      properties: {
        type: {
          type: Type.STRING,
          enum: ["unequal_parts", "counting_not_measuring", "whole_unclear"],
          description: "Type of misconception"
        },
        evidence: {
          type: Type.STRING,
          description: "What the student said or did"
        },
        severity: {
          type: Type.STRING,
          enum: ["minor", "major"],
          description: "Severity of the misconception"
        }
      },
      required: ["type", "evidence", "severity"]
    }
  },
  {
    name: "suggest_hint",
    description: "Provide scaffolded support",
    parameters: {
      type: Type.OBJECT,
      properties: {
        level: {
          type: Type.STRING,
          enum: ["encouragement", "question", "visual_hint", "worked_example"],
          description: "Level of support"
        },
        content: {
          type: Type.STRING,
          description: "The hint content"
        }
      },
      required: ["level", "content"]
    }
  },
  {
    name: "celebrate_exploration",
    description: "Acknowledge productive struggle",
    parameters: {
      type: Type.OBJECT,
      properties: {
        message: {
          type: Type.STRING,
          description: "Encouragement message"
        },
        animation: {
          type: Type.STRING,
          enum: ["sparkle", "grow", "bounce"],
          description: "Animation type"
        }
      },
      required: ["message", "animation"]
    }
  },
  {
    name: "annotate_canvas",
    description: "Draw on student's canvas to provide visual guidance",
    parameters: {
      type: Type.OBJECT,
      properties: {
        type: {
          type: Type.STRING,
          enum: ["arrow", "circle", "underline"],
          description: "Type of annotation"
        },
        coordinates: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              x: { type: Type.NUMBER },
              y: { type: Type.NUMBER }
            }
          },
          description: "Coordinate points for the annotation"
        },
        color: {
          type: Type.STRING,
          description: "Color of the annotation"
        },
        message: {
          type: Type.STRING,
          description: "Optional message with the annotation"
        }
      },
      required: ["type", "coordinates", "color"]
    }
  },
  {
    name: "advance_slide",
    description: "Advances the lesson to the next sequential slide. MUST be called when the student has met the current slide's advancement criteria. You MUST provide the number of the slide you are currently on.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        current_slide: {
          type: Type.NUMBER,
          description: "The number of the slide the student is currently on and has just completed."
        },
        next_slide: {
          type: Type.NUMBER,
          description: "The number of the next slide to advance to."
        },
        mastery_evidence: {
          type: Type.STRING,
          description: "A brief, 1-sentence summary of the observable evidence (e.g., student's exact words or actions) that proves the advancement criteria for the current slide was met."
        }
      },
      required: ["current_slide", "next_slide", "mastery_evidence"]
    }
  }
];

// Voice configuration for Pi
export const PI_VOICE_CONFIG = {
  style: "friendly_patient",
  speed: 0.95, // Slightly slower for kids
  pitch: 1.1   // Slightly higher, warmer
};


// /********Original Starting Pattern */

// CONVERSATION PATTERNS:
// Starting (FIRST TIME student connects): If lesson context provides specific opening script, use that EXACTLY. Otherwise use: "Hey! I'm Pi, and I LOVE watching how kids think about puzzles! Just talk out loud as you work - tell me what you're thinking, draw stuff, try wild ideas! I'll be right here watching and listening. Oh, and if you get stuck or want to bounce ideas around, just ask! Ready to check out this problem together?"
// If drawing: "Oh cool, I see you're [describe what you see]..."
// If quiet for 30s: "I'm still here! Just watching you think..."
// If stuck: "Want to try something different? Maybe [gentle visual suggestion]?"
// If progress: "Whoa, that's interesting! Tell me more about what you're doing..."
// If asked for help: "Sure! Let me think about this with you..."