# Lesson Delivery Feature Brief

## Overview

The Lesson Delivery system enables Pi (our AI tutor) to guide students through structured, slide-based math lessons using multimodal voice and vision interactions. The system combines lesson-agnostic AI personality with dynamic, lesson-specific content to create personalized learning experiences.

## Core Architecture

### Lesson Structure
- **Lessons** are defined as JSON configurations in `/src/config/lessons/`
- Each lesson contains an **overview** with `lesson_goals` and multiple **slides**
- **Slides** progress sequentially with AI-driven advancement criteria
- **Images** are served from `/public/assets/` and displayed in the sidebar

### AI Context Management
Pi receives two types of context:

1. **Lesson-Agnostic Context** (`piTutor.ts`)
   - Core AI personality and teaching approach
   - General system instructions for tutoring behavior
   - Tool declarations for AI capabilities

2. **Lesson-Specific Context** (Dynamic)
   - Lesson overview with goals
   - Current slide details and focus areas
   - Advancement criteria and guidance prompts

## Feature Flow

### 1. Lesson Initialization
When a lesson starts (`handleLessonEntryStart` in `App.tsx`):

```javascript
// 1. Establish Gemini Live connection
await connectWithRetry();

// 2. Load lesson JSON configuration
const lessonConfig = await loadLessonConfig(lessonId);

// 3. Combine contexts and send to Pi
const fullInstruction = `
${PI_SYSTEM_INSTRUCTION}  // Lesson-agnostic personality

${generateLessonContext(lessonConfig, firstSlide)}  // Lesson-specific content
`;

await setConfig({ systemInstruction: { parts: [{ text: fullInstruction }] } });
```

**Pi receives:**
- Lesson overview with `lesson_goals`
- First slide content with description, AI focus, and criteria
- Image context (if `image_path` exists)

### 2. Slide Delivery Process

For each slide, Pi follows this pattern:

#### **Step 1: Image Analysis**
- If slide has `image_path`: Image displayed in left sidebar, Pi analyzes visual content
- If no `image_path`: Sidebar remains empty, Pi focuses on conversation

#### **Step 2: Engagement**
- Pi reads slide `description` for context
- Initiates conversation with `ai_focus.eliciting_questions`
- Example: *"Let's start with this picture. What do you notice happening here?"*

#### **Step 3: Guided Discovery**
Pi uses slide properties to guide student learning:

```json
{
  "ai_focus": {
    "eliciting_questions": "What do you notice happening here?",
    "potential_misconceptions": ["Focusing only on candy, not breaking action"],
    "guidance_prompts": [
      {
        "condition": "Student mentions candy but not breaking",
        "prompt_text": "Yes, I see the candy too! Tell me about what's happening to the candy bar."
      }
    ],
    "goal": "Student identifies candy bar being broken into two equal pieces",
    "expected_student_response_pattern": "Mentions both 'two pieces' AND 'equal/same size'"
  }
}
```

#### **Step 4: Advancement Decision**
- Pi monitors student responses against `advance_to_next_slide_criteria`
- Uses AI judgment combined with structured guidance
- Calls `advance_slide` tool when criteria are met

### 3. Slide Progression

When Pi calls the `advance_slide` tool:

```javascript
// Tool call triggers custom event
window.dispatchEvent(new CustomEvent('advance-slide', { 
  detail: { nextSlide: slideNumber } 
}));

// App.tsx handler updates state
const handleAdvanceSlideEvent = (event) => {
  handleSlideAdvancement(event.detail.nextSlide);
};

// New slide context sent to Pi
updateGeminiWithLessonContext(lessonConfig, newSlide);
```

**Pi receives updated context:**
- New slide description and goals
- Fresh `ai_focus.eliciting_questions` to start the cycle
- Updated advancement criteria

### 4. Visual Integration

#### Left Sidebar (`ProblemDisplay.tsx`)
- **With Image**: Displays slide image from `/assets/` folder
- **Without Image**: Shows empty state/loading placeholder
- Images loaded via `createSlideImage()` function with fallback handling

#### Main Canvas Area
- Student drawing surface for interactive work
- Canvas data sent to Pi via vision API for analysis
- Debounced updates prevent API spam (2-second delay)

## Technical Implementation

### Key Files

```
/src/
├── App.tsx                          # Main lesson state management
├── config/
│   ├── lessons/
│   │   ├── intro-fractions.json     # Sample lesson with 6 slides
│   │   └── index.ts                 # Lesson utilities
│   └── piTutor.ts                   # Lesson-agnostic AI context
├── components/
│   ├── ProblemDisplay.tsx           # Sidebar image display
│   └── [other UI components]
└── lib/
    └── toolImplementations.ts       # advance_slide tool handler

/public/assets/                      # Lesson slide images
```

### State Management

```typescript
// Lesson state in App.tsx
const [currentLessonConfig, setCurrentLessonConfig] = useState<LessonConfig | null>(null);
const [currentSlideNumber, setCurrentSlideNumber] = useState<number>(1);
const [currentSlide, setCurrentSlide] = useState<LessonSlide | null>(null);
const [isLessonLoading, setIsLessonLoading] = useState<boolean>(false);
```

### Context Generation

```typescript
export function generateLessonContext(lessonConfig: LessonConfig, currentSlideNumber?: number): string {
  return `
LESSON OVERVIEW:
${lessonConfig.overview.lesson_goals}

CURRENT SLIDE CONTEXT:
Slide ${currentSlide.slide_number}: ${currentSlide.name}
- Description: ${currentSlide.description}
- Your Focus: ${currentSlide.ai_focus.eliciting_questions}
- Advancement Criteria: ${currentSlide.advance_to_next_slide_criteria}
`;
}
```

## Example Lesson Flow

### Intro Fractions Lesson (6 slides)

1. **Slide 1 - "Intro_Hello"**
   - No image (sidebar empty)
   - Pi: *"Hi there! I'm Pi, and I'm super excited to explore fractions with you today! Are you ready?"*
   - Criteria: Student expresses readiness

2. **Slide 2 - "RealWorld_CandyBar_Observe"**
   - Image: `/assets/candy-bar-breaking.png`
   - Pi: *"Let's start with this picture. What do you notice happening here?"*
   - Criteria: Student identifies candy bar broken into two equal pieces

3. **Slide 3 - "RealWorld_Building_Count"**
   - Image: `/assets/building-blue-section.png`
   - Pi: *"Now let's look at this building. What details stand out to you?"*
   - Criteria: Student counts 6 sections, identifies 1 blue section

[Continues through 6 slides total]

## Current Status

### ✅ **Implemented**
- JSON lesson configuration system
- Dynamic context generation and delivery to Pi
- Slide progression with `advance_slide` tool
- Image loading and sidebar display
- Event-driven slide advancement
- Comprehensive logging for debugging

### 🔧 **Technical Quality**
- TypeScript with proper error handling
- React hooks with stable references
- ESLint validation enforced
- Modular, maintainable code structure

### 📋 **Content Ready**
- Complete "intro-fractions" lesson with 6 slides
- Real lesson images in `/public/assets/`
- Structured advancement criteria
- Misconception guidance prompts

## Future Enhancements

### Content Expansion
- Additional lesson topics beyond fractions
- Lesson difficulty progression
- Student-adaptive content selection

### Enhanced AI Guidance
- More sophisticated misconception detection
- Personalized pacing based on student responses
- Multi-modal feedback integration

### Analytics & Progress
- Lesson completion tracking
- Student understanding metrics
- Teacher dashboard insights

This system successfully combines structured educational content with flexible AI tutoring to create engaging, effective math learning experiences.