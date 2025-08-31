import React, { useState, useRef, useEffect, useCallback } from 'react';
import './ProblemDisplay.scss';
import { SketchyButton } from './ui/SketchyButton';
import { VisualProblem, getNextProblem } from '../data/adaptiveProblems';
import { LessonSlide } from '../config/lessons/types';

interface ProblemDisplayProps {
  onImageUpload: (imageData: string) => void;
  lessonId?: string;
  onProblemChange?: (problem: VisualProblem) => void;
  // New lesson slide props
  currentSlide?: LessonSlide | null;
  slideNumber?: number;
  isLessonLoading?: boolean;
}

const ProblemDisplay: React.FC<ProblemDisplayProps> = ({ 
  onImageUpload, 
  lessonId, 
  onProblemChange,
  currentSlide,
  slideNumber,
  isLessonLoading
}) => {
  // 1. STATE HOOKS
  const [problemImage, setProblemImage] = useState<string | null>(null);
  const [currentProblem, setCurrentProblem] = useState<VisualProblem | null>(null);
  const [attemptCount, setAttemptCount] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 2. MEMOIZED CALLBACKS
  const createProblemImage = useCallback((problem: VisualProblem) => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');
    
    if (!ctx) return;

    // White background
    ctx.fillStyle = '#FFFEF7';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Visual prompt (large emojis/symbols)
    ctx.font = '72px Arial';
    ctx.fillStyle = '#2D3748';
    ctx.textAlign = 'center';
    ctx.fillText(problem.visualPrompt, canvas.width / 2, canvas.height / 2 + 20);
    ctx.textAlign = 'left';

    // Convert to image
    const imageData = canvas.toDataURL();
    setProblemImage(imageData);
    onImageUpload(imageData);
  }, [onImageUpload]);

  const createSlideImage = useCallback(async (slide: LessonSlide) => {
    if (slide.image_path) {
      console.log(`Attempting to load slide image: ${slide.image_path}`);
      // Load the actual slide image directly
      try {
        const response = await fetch(slide.image_path);
        console.log(`Fetch response status: ${response.status} ${response.statusText}`);
        if (response.ok) {
          const blob = await response.blob();
          console.log(`Successfully loaded blob, size: ${blob.size} bytes`);
          const reader = new FileReader();
          reader.onload = () => {
            const imageData = reader.result as string;
            console.log(`Image converted to data URL, length: ${imageData.length}`);
            setProblemImage(imageData);
            onImageUpload(imageData);
          };
          reader.onerror = (error) => {
            console.error(`FileReader error:`, error);
          };
          reader.readAsDataURL(blob);
          return; // Exit early if we successfully loaded the image
        } else {
          console.error(`Failed to fetch image: ${response.status} ${response.statusText}`);
        }
      } catch (error) {
        console.error(`Failed to load slide image ${slide.image_path}:`, error);
      }
    } else {
      console.log('No image_path provided for slide');
    }

    // Fallback: create canvas with slide info if image fails to load
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');
    
    if (!ctx) return;

    // White background
    ctx.fillStyle = '#FFFEF7';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Slide title
    ctx.font = 'bold 24px Arial';
    ctx.fillStyle = '#2D3748';
    ctx.textAlign = 'center';
    ctx.fillText(`Slide ${slide.slide_number}`, canvas.width / 2, 40);

    // Slide name
    ctx.font = '18px Arial';
    ctx.fillStyle = '#4A5568';
    ctx.fillText(slide.name, canvas.width / 2, 70);

    // Description (wrapped text)
    ctx.font = '16px Arial';
    ctx.fillStyle = '#2D3748';
    const words = slide.description.split(' ');
    const lines = [];
    let currentLine = words[0];
    const maxWidth = 350;

    for (let i = 1; i < words.length; i++) {
      const word = words[i];
      const width = ctx.measureText(currentLine + ' ' + word).width;
      if (width < maxWidth) {
        currentLine += ' ' + word;
      } else {
        lines.push(currentLine);
        currentLine = word;
      }
    }
    lines.push(currentLine);

    // Draw wrapped text
    lines.forEach((line, index) => {
      ctx.fillText(line, canvas.width / 2, 110 + (index * 25));
    });

    // Note about missing image
    if (slide.image_path) {
      ctx.font = '14px Arial';
      ctx.fillStyle = '#E53E3E';
      ctx.fillText(`Failed to load: ${slide.image_path}`, canvas.width / 2, 250);
    }

    // Convert to image
    const imageData = canvas.toDataURL();
    setProblemImage(imageData);
    onImageUpload(imageData);
  }, [onImageUpload]);

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const imageData = event.target?.result as string;
      setProblemImage(imageData);
      onImageUpload(imageData);
    };
    reader.readAsDataURL(file);
  }, [onImageUpload]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const imageData = event.target?.result as string;
        setProblemImage(imageData);
        onImageUpload(imageData);
      };
      reader.readAsDataURL(file);
    }
  }, [onImageUpload]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const triggerFileSelect = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const loadNextProblem = useCallback((wasSuccessful: boolean = true) => {
    if (currentProblem) {
      const nextProblem = getNextProblem(currentProblem.id, wasSuccessful, attemptCount);
      if (nextProblem) {
        setCurrentProblem(nextProblem);
        setAttemptCount(wasSuccessful ? 0 : attemptCount + 1);
        createProblemImage(nextProblem);
        if (onProblemChange) {
          onProblemChange(nextProblem);
        }
      }
    }
  }, [currentProblem, attemptCount, createProblemImage, onProblemChange]);

  // 3. EFFECT HOOKS
  useEffect(() => {
    // Only two states now: slide ready or lesson loading
    if (currentSlide) {
      // State 1: We have a lesson slide ready to display
      console.log('Displaying lesson slide:', JSON.stringify(currentSlide, null, 2));
      createSlideImage(currentSlide).catch(error => {
        console.error('Error in createSlideImage:', error);
      });
    } else if (isLessonLoading) {
      // State 2: Lesson is loading, wait
      console.log('Lesson is loading, waiting...');
      // Don't do anything - wait for the lesson to load
    }
    // REMOVED: No more fallback to legacy system - only use lesson slides
  }, [currentSlide, isLessonLoading, createSlideImage]);

  // 4. RETURN STATEMENT
  return (
    <div className="problem-display">
      {!problemImage ? (
        <div 
          className="upload-area"
          onDrop={handleDrop}
          onDragOver={handleDragOver}
        >
          <div className="upload-content">
            <span className="upload-icon">📷</span>
            <h3>Add Problem</h3>
            <p>Drop image here</p>
            
            <SketchyButton onClick={triggerFileSelect} variant="primary" size="small">
              Browse
            </SketchyButton>
            
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileSelect}
              style={{ display: 'none' }}
            />
          </div>
        </div>
      ) : (
        <div className="problem-image-container">
          <img 
            src={problemImage} 
            alt="Math problem" 
            className="problem-image"
          />
          <div className="problem-controls">
            <button 
              className="change-image-btn"
              onClick={triggerFileSelect}
              title="Upload custom image"
            >
              📷
            </button>
            {currentProblem && (
              <button 
                className="next-problem-btn"
                onClick={() => loadNextProblem(true)}
                title="Next problem"
              >
                ➡️
              </button>
            )}
          </div>
          {currentProblem && (
            <div className="problem-hint">
              💡 Ask Pi if you need help!
            </div>
          )}
        </div>
      )}

    </div>
  );
};

export default ProblemDisplay;