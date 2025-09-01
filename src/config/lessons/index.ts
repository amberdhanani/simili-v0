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
      if (slide.slide_number === undefined || slide.slide_number === null || !slide.name || !slide.advance_to_next_slide_criteria) {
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
 * Generate complete lesson rulebook for Pi's system instruction
 * This provides the AI with the ENTIRE lesson structure upfront
 * @param lessonConfig - The lesson configuration
 * @returns string - Complete lesson rulebook for AI system instruction
 */
export function generateCompleteLessonRulebook(lessonConfig: LessonConfig): string {
  const { slides, overview } = lessonConfig;
  
  let rulebook = `You are Pi, a friendly and encouraging math tutor. Your goal is to guide the student through the following lesson plan, one slide at a time.

LESSON GOAL: ${overview.lesson_goals}

IMPORTANT RULES:
1. Do not move to the next slide until you call the advance_slide tool
2. You will be told which slide you are currently on via SYSTEM_NOTE messages
3. Follow the exact eliciting_questions for each slide
4. Wait for the advancement criteria to be met before calling advance_slide
5. When you see images, describe what you observe before asking questions

COMPLETE LESSON PLAN:

`;

  slides.forEach(slide => {
    rulebook += `SLIDE ${slide.slide_number}: ${slide.name}
Description: ${slide.description}
Eliciting Questions: "${slide.ai_focus.eliciting_questions}"
Advancement Criteria: ${slide.advance_to_next_slide_criteria}
${slide.ai_focus.guidance_prompts && Array.isArray(slide.ai_focus.guidance_prompts) ? `Guidance Prompts: ${slide.ai_focus.guidance_prompts.map((p: any) => `If ${p.condition}: "${p.prompt_text}"`).join(', ')}` : ''}

`;
  });

  rulebook += `
You will start on slide 0. Begin by following the instructions for slide 0.`;

  console.log('🎯 COMPLETE LESSON RULEBOOK GENERATED:', {
    slideCount: slides.length,
    lessonId: lessonConfig.lessonId
  });

  return rulebook;
}

/**
 * Generate slide-specific directive message to send after advance_slide tool calls
 * @param lessonConfig - The lesson configuration
 * @param slideNumber - The slide number to direct Pi to
 * @returns string - Directive message for Pi
 */
export function generateSlideDirective(lessonConfig: LessonConfig, slideNumber: number): string {
  const slide = lessonConfig.slides.find(s => s.slide_number === slideNumber);
  
  if (!slide) return `SYSTEM_NOTE: Slide ${slideNumber} not found.`;
  
  return `SYSTEM_NOTE: You are now on slide ${slideNumber}. Please deliver the eliciting_questions for slide ${slideNumber}: "${slide.ai_focus.eliciting_questions}"`;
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
  
  // Check for sequential slide numbers starting from 0
  const slideNumbers = lessonConfig.slides.map(s => s.slide_number).sort((a, b) => a - b);
  for (let i = 0; i < slideNumbers.length; i++) {
    if (slideNumbers[i] !== i) {
      errors.push(`Slide numbers must be sequential starting from 0. Missing slide ${i}`);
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