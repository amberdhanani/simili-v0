/**
 * Lesson Configuration Utilities
 * 
 * Provides functions for loading lesson configurations and generating
 * AI system instruction context for lesson-aware behavior
 */

import { LessonConfig, LessonSlide, LessonLoadResult } from './types';

/**
 * Load a lesson configuration from JSON file
 * @param lessonId - The lesson identifier (e.g., 'intro-fractions')
 * @returns Promise<LessonLoadResult> - The loaded lesson configuration
 */
export async function loadLessonConfig(lessonId: string): Promise<LessonLoadResult> {
  try {
    // Import the lesson JSON file
    const lessonModule = await import(`./${lessonId}.json`);
    const lessonData = lessonModule.default || lessonModule;
    
    // Validate basic structure - should be array with overview as first item
    if (!Array.isArray(lessonData) || lessonData.length === 0) {
      return {
        success: false,
        error: `Invalid lesson structure for ${lessonId}: expected array with overview and slides`
      };
    }
    
    // Extract overview (first item) and slides (remaining items)
    const [overviewItem, ...slideItems] = lessonData;
    
    // Validate overview structure
    if (!overviewItem.overview || !overviewItem.overview.lesson_goals) {
      return {
        success: false,
        error: `Invalid lesson structure for ${lessonId}: missing overview with lesson_goals`
      };
    }
    
    // Validate slides array
    if (slideItems.length === 0) {
      return {
        success: false,
        error: `Invalid lesson structure for ${lessonId}: no slides found`
      };
    }
    
    // Validate each slide has required properties
    for (const slide of slideItems) {
      if (!slide.slide_number || !slide.name || !slide.advance_to_next_slide_criteria) {
        return {
          success: false,
          error: `Invalid slide structure in ${lessonId}: missing required properties`
        };
      }
    }
    
    const config: LessonConfig = {
      lessonId,
      overview: overviewItem.overview,
      slides: slideItems.sort((a, b) => a.slide_number - b.slide_number) // Ensure slides are in order
    };
    
    return {
      success: true,
      config
    };
  } catch (error) {
    console.error(`Failed to load lesson ${lessonId}:`, error);
    return {
      success: false,
      error: `Failed to load lesson ${lessonId}: ${error instanceof Error ? error.message : 'Unknown error'}`
    };
  }
}

/**
 * Generate lesson-specific context to append to Pi's system instruction
 * This provides the AI with detailed information about the current lesson structure
 * @param lessonConfig - The lesson configuration
 * @param currentSlideNumber - The currently active slide number (optional)
 * @returns string - Formatted lesson context for AI system instruction
 */
export function generateLessonContext(lessonConfig: LessonConfig, currentSlideNumber?: number): string {
  const { lessonId, overview, slides } = lessonConfig;
  
  return `
CRITICAL CONTEXT RESET:
COMPLETELY FORGET all previous examples, food items, or mathematical content from earlier conversations.
IGNORE any previous mentions of pizza, cookies, or unrelated food items from your training or earlier contexts.
ONLY focus on the current lesson slide content below. Do NOT reference pizza, cookies, or any food items not specified in the current slide keywords.

CRITICAL SPEAKING RULE:
When you ask a question, STOP TALKING immediately after the question mark. Do NOT add follow-up comments, encouragement, or additional prompts. Wait for student response.

LESSON-SPECIFIC CONTEXT:
You are currently teaching the "${lessonId}" lesson.

LESSON GOALS:
${overview.lesson_goals}

CURRENT SLIDE FOCUS:
${currentSlideNumber ? (() => {
  const currentSlide = slides.find(s => s.slide_number === currentSlideNumber);
  if (!currentSlide) return `You are starting the lesson.`;
  
  return `You are currently on SLIDE ${currentSlide.slide_number}: ${currentSlide.name}

${currentSlide.slide_number === 1 ? `
OPENING SCRIPT (USE EXACTLY AS WRITTEN):
Say ONLY this exact sentence: "${currentSlide.ai_focus.eliciting_questions}"
IMMEDIATELY STOP TALKING after the question mark. Say nothing else.
Do NOT add: "Let's get started", "I'm excited", or any other commentary.

SILENCE REQUIREMENT:
After asking "Are you ready to discover some really cool patterns?" you must:
- STOP speaking completely
- Wait in SILENCE for student to respond  
- Do NOT prompt them further
- Do NOT encourage or guide them to respond

CRITICAL SLIDE 1 RULE:
- You MUST wait for the student to actually SAY "ready", "yes", "let's go" or similar
- Do NOT assume they are ready
- Do NOT advance to slide 2 until you HEAR their voice saying they're ready
- Only call advance_slide tool AFTER the student gives verbal confirmation
- Stay on slide 1 until this happens - do not jump to candy bar content
` : ''}

CRITICAL SLIDE CONTEXT:
- ONLY discuss content related to: ${currentSlide.keywords.join(', ')}
- Current slide description: ${currentSlide.description}
- Do NOT reference pizza, previous food examples, or unrelated mathematical scenarios
- Focus EXCLUSIVELY on this slide's specific visual and learning objectives

- YOUR FOCUS: ${currentSlide.slide_number === 1 ? 'Use the opening script above' : (currentSlide.ai_focus.eliciting_questions || 'Engage with student')}
- ADVANCEMENT CRITERIA: ${currentSlide.advance_to_next_slide_criteria}
- WATCH FOR: ${Array.isArray(currentSlide.ai_focus.potential_misconceptions) 
    ? currentSlide.ai_focus.potential_misconceptions.join(', ') 
    : currentSlide.ai_focus.potential_misconceptions || 'No specific misconceptions'}

CRITICAL: Listen for student responses that match "${currentSlide.advance_to_next_slide_criteria}" then IMMEDIATELY call advance_slide tool.`;
})() : `You are starting the lesson. Begin with slide 1.`}

LESSON FLOW INSTRUCTIONS:
1. START with slide 1 and progress sequentially
2. DO NOT advance until current slide's criteria is met
3. Use the eliciting_questions and guidance_prompts for each slide
4. Watch for the potential_misconceptions listed
5. CRITICAL: When advance criteria is met, call advance_slide tool
6. ALWAYS call advance_slide tool when moving - this updates visual display

SLIDE ADVANCEMENT RULES:
- Monitor student responses for specific evidence that meets advancement criteria
- Collect concrete evidence before advancing (direct quotes, observations)
- Call advance_slide tool with current_slide, next_slide, and mastery_evidence
- Never verbally move to new slide content without calling the tool first
`;
}

/**
 * Get a specific slide by number from a lesson config
 * @param lessonConfig - The lesson configuration
 * @param slideNumber - The slide number to retrieve
 * @returns LessonSlide | null - The slide or null if not found
 */
export function getSlideByNumber(lessonConfig: LessonConfig | null, slideNumber: number): LessonSlide | null {
  if (!lessonConfig) return null;
  return lessonConfig.slides.find(slide => slide.slide_number === slideNumber) || null;
}

/**
 * Get the first slide of a lesson (typically slide 1)
 * @param lessonConfig - The lesson configuration
 * @returns LessonSlide | null - The first slide or null if no slides
 */
export function getFirstSlide(lessonConfig: LessonConfig): LessonSlide | null {
  if (!lessonConfig.slides.length) return null;
  return lessonConfig.slides[0];
}

/**
 * Get the next slide number after the current one
 * @param lessonConfig - The lesson configuration
 * @param currentSlideNumber - The current slide number
 * @returns number | null - The next slide number or null if at end
 */
export function getNextSlideNumber(lessonConfig: LessonConfig, currentSlideNumber: number): number | null {
  const currentIndex = lessonConfig.slides.findIndex(slide => slide.slide_number === currentSlideNumber);
  if (currentIndex === -1 || currentIndex >= lessonConfig.slides.length - 1) {
    return null; // Not found or at last slide
  }
  return lessonConfig.slides[currentIndex + 1].slide_number;
}

/**
 * Validate that a lesson configuration is complete and valid
 * @param lessonConfig - The lesson configuration to validate
 * @returns { valid: boolean; errors: string[] } - Validation result
 */
export function validateLessonConfig(lessonConfig: LessonConfig): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  
  if (!lessonConfig.lessonId) {
    errors.push('Missing lessonId');
  }
  
  if (!lessonConfig.overview || !lessonConfig.overview.lesson_goals) {
    errors.push('Missing overview with lesson_goals');
  }
  
  if (!lessonConfig.slides || lessonConfig.slides.length === 0) {
    errors.push('No slides defined');
    return { valid: false, errors };
  }
  
  // Check for sequential slide numbers starting from 1
  const slideNumbers = lessonConfig.slides.map(s => s.slide_number).sort((a, b) => a - b);
  for (let i = 0; i < slideNumbers.length; i++) {
    if (slideNumbers[i] !== i + 1) {
      errors.push(`Slide numbers must be sequential starting from 1. Missing slide ${i + 1}`);
      break;
    }
  }
  
  // Validate each slide
  lessonConfig.slides.forEach((slide, index) => {
    const slidePrefix = `Slide ${slide.slide_number}`;
    
    if (!slide.name) errors.push(`${slidePrefix}: Missing name`);
    if (!slide.state_trigger) errors.push(`${slidePrefix}: Missing state_trigger`);
    if (!slide.advance_to_next_slide_criteria) errors.push(`${slidePrefix}: Missing advance_to_next_slide_criteria`);
    if (!slide.keywords || slide.keywords.length === 0) errors.push(`${slidePrefix}: Missing keywords`);
    if (!slide.description) errors.push(`${slidePrefix}: Missing description`);
    if (!slide.use_cases || slide.use_cases.length === 0) errors.push(`${slidePrefix}: Missing use_cases`);
  });
  
  return {
    valid: errors.length === 0,
    errors
  };
}