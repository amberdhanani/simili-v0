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
 * Generate lesson-specific context to append to Pi's system instruction
 * This provides the AI with detailed information about the current lesson structure
 * @param lessonConfig - The lesson configuration
 * @param currentSlideNumber - The currently active slide number (optional)
 * @returns string - Formatted lesson context for AI system instruction
 */
export function generateLessonContext(lessonConfig: LessonConfig, currentSlideNumber?: number): string {
  const { slides } = lessonConfig;
  const currentSlide = slides.find(s => s.slide_number === currentSlideNumber);
  
  if (!currentSlide) return "Starting lesson...";
  
  if (currentSlide.slide_number === 0) {
    console.log('🎯 SLIDE 0 CONTEXT PROVIDED TO GEMINI:', {
      currentSlide: currentSlide.slide_number,
      nextSlide: currentSlide.slide_number + 1,
      criteria: currentSlide.advance_to_next_slide_criteria
    });
    
    return `FIRST RESPONSE: Say exactly "${currentSlide.ai_focus.eliciting_questions}" and nothing else.

THEN: Wait for student to say yes/ready/let's go.

WHEN student shows readiness: use the advance_slide TOOL FUNCTION with parameters current_slide=0, next_slide=1, mastery_evidence="Student expressed readiness"`;
  }
  
  // For other slides, similar simple format
  return `SLIDE ${currentSlide.slide_number} - ${currentSlide.name}:

Ask: "${currentSlide.ai_focus.eliciting_questions || 'Engage with student'}"

Wait for student to: ${currentSlide.advance_to_next_slide_criteria}

When criteria met → use the advance_slide TOOL FUNCTION with parameters current_slide=${currentSlide.slide_number}, next_slide=${currentSlide.slide_number + 1}, mastery_evidence="[describe what student said/did]"

Focus: ${currentSlide.description}`;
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