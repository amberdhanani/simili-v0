import { useEffect, useState, useCallback } from 'react';
import { LiveAPIProvider } from './contexts/LiveAPIContext';
import { useLiveAPIContext } from './contexts/LiveAPIContext';
import { PI_SYSTEM_INSTRUCTION, piToolDeclarations } from './config/piTutor';
import { loadLessonConfig, generateLessonContext, getFirstSlide, getSlideByNumber } from './config/lessons';
import { LessonConfig, LessonSlide } from './config/lessons/types';
import { VoiceInput } from './components/VoiceInput';
import UnifiedCanvas from './components/UnifiedCanvas';
import MinimalToolbar from './components/MinimalToolbar';
import ProblemDisplay from './components/ProblemDisplay';
import TeacherPanel from './components/TeacherPanel';
import VoicePermissionModal from './components/VoicePermissionModal';
import LessonHomepage from './components/LessonHomepage';
import LessonTransition from './components/LessonTransition';
import LessonEntryPopup from './components/LessonEntryPopup';
import { ToolCallFeedback } from './components/ToolCallFeedback';
import { handleToolCall } from './lib/toolImplementations';
import { useConnectionRetry } from './hooks/useConnectionRetry';
import { useDebounce } from './hooks/useDebounce';
import { sessionRecorder } from './lib/sessionRecorder';
import { Modality } from '@google/genai';
import './App.scss';

// Main Simili App Component
function SimiliApp() {
  // 1. STATE HOOKS
  const { client, setConfig, setModel, connect, disconnect, connected } = useLiveAPIContext();
  const [canvasImageData, setCanvasImageData] = useState<string>('');
  const debouncedCanvasData = useDebounce(canvasImageData, 2000);
  const [problemImage, setProblemImage] = useState<string>('');
  const [showVoicePermission, setShowVoicePermission] = useState(false);
  const [showTeacherPanel, setShowTeacherPanel] = useState(false);
  const [selectedLesson, setSelectedLesson] = useState<string | null>(null);
  const [isManualDisconnect, setIsManualDisconnect] = useState(false);
  const [showTransition, setShowTransition] = useState(false);
  const [transitionLesson, setTransitionLesson] = useState<string>('');
  const [currentTool, setCurrentTool] = useState<'pencil' | 'eraser' | 'text'>('pencil');
  const [currentColor, setCurrentColor] = useState('#2D3748');
  const [showLessonEntry, setShowLessonEntry] = useState(false);
  const [clearTrigger, setClearTrigger] = useState(0);
  
  // Lesson state management
  const [currentLessonConfig, setCurrentLessonConfig] = useState<LessonConfig | null>(null);
  const [currentSlideNumber, setCurrentSlideNumber] = useState<number>(1);
  const [currentSlide, setCurrentSlide] = useState<LessonSlide | null>(null);
  const [isLessonLoading, setIsLessonLoading] = useState<boolean>(false);
  const [hasInitialGreetingBeenSent, setHasInitialGreetingBeenSent] = useState<boolean>(false);

  // 2. CUSTOM HOOKS
  const { connectWithRetry, reset } = useConnectionRetry(
    connect,
    3, // max retries
    2000 // initial delay
  );

  // 3. MEMOIZED CALLBACKS
  const handleCanvasChange = useCallback((imageData: string) => {
    setCanvasImageData(imageData);
  }, []);

  const sendToVisionAPI = useCallback((problemImg: string, canvasImg: string) => {
    if (!client || !connected) {
      console.log('Vision API: Client not ready or not connected');
      return;
    }
    
    try {
      // Convert data URLs to base64
      const problemBase64 = problemImg.split(',')[1];
      const canvasBase64 = canvasImg.split(',')[1];
      
      if (!problemBase64 || !canvasBase64) {
        console.log('Vision API: Invalid image data', {
          hasProblemData: !!problemBase64,
          hasCanvasData: !!canvasBase64,
          problemImgStart: problemImg?.substring(0, 50),
          canvasImgStart: canvasImg?.substring(0, 50)
        });
        return;
      }
      
      console.log('Vision API: Sending problem and canvas images to Pi...');
      console.log('Problem image size:', problemBase64.length, 'bytes');
      console.log('Canvas image size:', canvasBase64.length, 'bytes');
      console.log('Problem image type:', problemImg.split(',')[0]);
      console.log('Canvas image type:', canvasImg.split(',')[0]);
      
      // Send both images with clear labels in one call
      client.sendRealtimeInput([
        {
          mimeType: 'image/jpeg',
          data: problemBase64
        },
        {
          mimeType: 'image/jpeg', 
          data: canvasBase64
        }
      ]);
      
      console.log('Vision API: Successfully sent both images to Pi');
      
      // Send contextual message with lesson slide information
      setTimeout(() => {
        if (client && connected) {
          const contextMessage = currentSlide 
            ? `Status Update: The student is now on Slide ${currentSlide.slide_number} ('${currentSlide.name}'). The latest images from their workspace are attached. Please refer to your system instructions for how to guide them.`
            : `Here are the latest images from the student's workspace. Please refer to your system instructions for how to guide them on the current slide.`;
            
          client.send({ text: contextMessage });
        }
      }, 200);
      
    } catch (error) {
      console.error('Error sending images to vision API:', error);
    }
  }, [client, connected, currentSlide]);

  const checkMicrophonePermission = useCallback(async (): Promise<boolean> => {
    try {
      const result = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      return result.state === 'granted';
    } catch (error) {
      // Fallback for browsers that don't support permissions API
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach(track => track.stop());
        return true;
      } catch {
        return false;
      }
    }
  }, []);

  const handleVoiceAllow = useCallback(async () => {
    setShowVoicePermission(false);
    try {
      console.log('Attempting to connect to Gemini Live...');
      await connectWithRetry();
      console.log('Connection initiated - session will remain active until you click End Session');
    } catch (error) {
      alert('Failed to connect after multiple attempts. Please check your API key and internet connection.');
      console.error('Connection error:', error);
    }
  }, [connectWithRetry]);

  const handleVoiceDeny = useCallback(() => {
    setShowVoicePermission(false);
  }, []);

  const handleDisconnect = useCallback(async () => {
    console.log('Manual disconnect requested');
    setIsManualDisconnect(true); // Prevent auto-reconnection
    reset(); // Reset retry logic
    const session = sessionRecorder.endSession();
    if (session) {
      console.log('Session saved:', session);
      console.log(`Total reasoning steps: ${session.reasoningSteps.length}`);
      console.log(`Total misconceptions: ${session.misconceptions.length}`);
    }
    
    // Disconnect and wait a moment for cleanup
    disconnect();
    console.log('Disconnecting... waiting for cleanup');
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    setSelectedLesson(null); // Return to lesson selection
    console.log('Returned to lesson selection');
  }, [reset, disconnect]);

  const handleProblemImageUpload = useCallback((imageData: string) => {
    // Prevent duplicate uploads of the same image data
    if (problemImage === imageData) {
      console.log('Duplicate problem image upload ignored');
      return;
    }
    
    setProblemImage(imageData);
    // Only send to vision API if initial greeting has already been sent
    // This prevents ProblemDisplay from triggering the first interaction
    if (canvasImageData && connected && client && hasInitialGreetingBeenSent) {
      console.log('Problem image updated after initial greeting, sending to vision API');
      sendToVisionAPI(imageData, canvasImageData);
    } else {
      console.log('Problem image uploaded but waiting for initial greeting to complete');
    }
  }, [problemImage, canvasImageData, connected, client, hasInitialGreetingBeenSent, sendToVisionAPI]);

  const handleLessonSelect = useCallback((lessonId: string) => {
    console.log('Lesson selected:', lessonId);
    const lessons = [
      { id: 'intro-fractions', title: 'Parts & Wholes' },
      { id: 'equivalent-fractions', title: 'Same Amount, Different Ways' },
      { id: 'comparing-fractions', title: 'Bigger or Smaller?' },
      { id: 'fractions-number-line', title: 'Finding Your Spot' },
      { id: 'unit-fractions', title: 'Special One-Pieces' },
      { id: 'fraction-word-problems', title: 'Real-Life Stories' }
    ];
    
    const lesson = lessons.find(l => l.id === lessonId);
    console.log('Found lesson:', lesson);
    setTransitionLesson(lesson?.title || 'Math Adventures');
    setShowTransition(true);
    setIsManualDisconnect(false);
    console.log('Starting transition for:', lesson?.title);
  }, []);

  const handleTransitionComplete = useCallback(() => {
    console.log('Transition completed, showing lesson entry popup...');
    setShowTransition(false);
    // Find the lesson ID from the title to set selected lesson properly
    const lessons = [
      { id: 'intro-fractions', title: 'Parts & Wholes' },
      { id: 'equivalent-fractions', title: 'Same Amount, Different Ways' },
      { id: 'comparing-fractions', title: 'Bigger or Smaller?' },
      { id: 'fractions-number-line', title: 'Finding Your Spot' },
      { id: 'unit-fractions', title: 'Special One-Pieces' },
      { id: 'fraction-word-problems', title: 'Real-Life Stories' }
    ];
    const lesson = lessons.find(l => l.title === transitionLesson);
    setSelectedLesson(lesson?.id || 'intro-fractions');
    // Show lesson entry popup instead of auto-connecting
    setShowLessonEntry(true);
  }, [transitionLesson]);

  const handleManualSendToPi = useCallback(() => {
    if (canvasImageData && problemImage) {
      console.log('Manual send to Pi requested');
      sendToVisionAPI(problemImage, canvasImageData);
    } else {
      console.log('Manual send failed - missing canvas or problem image');
    }
  }, [canvasImageData, problemImage, sendToVisionAPI]);

  const handleToolChange = useCallback((tool: 'pencil' | 'eraser' | 'text') => {
    setCurrentTool(tool);
  }, []);

  const handleClear = useCallback(() => {
    setClearTrigger(prev => prev + 1);
  }, []);

  // Lesson management callbacks
  const updateGeminiWithLessonContext = useCallback(async (lessonConfig: LessonConfig, slide: LessonSlide) => {
    if (!client || !connected) {
      console.log('Cannot update Gemini - not connected');
      return;
    }

    try {
      // Build lesson-aware system instruction
      const lessonContext = generateLessonContext(lessonConfig, slide.slide_number);
      const fullInstruction = `${PI_SYSTEM_INSTRUCTION}\n\n${lessonContext}`;

      console.log(`Updating Gemini with slide ${slide.slide_number} context`);
      console.log('🎯 LESSON CONTEXT GENERATED:');
      console.log(lessonContext);
      console.log('📝 Full system instruction being sent:', fullInstruction.substring(0, 500) + '...');
      
      // Update the configuration with new system instruction
      await setConfig({
        systemInstruction: {
          parts: [{ text: fullInstruction }]
        },
        tools: [{ functionDeclarations: piToolDeclarations }],
        responseModalities: [Modality.AUDIO]
      });
    } catch (error) {
      console.error('Error updating Gemini with lesson context:', error);
    }
  }, [client, connected, setConfig]);

  // Update lesson context when connection becomes active
  useEffect(() => {
    if (connected && client && currentLessonConfig && currentSlide) {
      console.log('Connection now active - updating lesson context');
      updateGeminiWithLessonContext(currentLessonConfig, currentSlide);
    }
  }, [connected, client, currentLessonConfig, currentSlide, updateGeminiWithLessonContext]);

  const loadLesson = useCallback(async (lessonId: string) => {
    console.log(`Loading lesson: ${lessonId}`);
    setIsLessonLoading(true);
    setHasInitialGreetingBeenSent(false); // Reset for the new session
    
    try {
      const result = await loadLessonConfig(lessonId);
      
      if (result.success && result.config) {
        setCurrentLessonConfig(result.config);
        setCurrentSlideNumber(1);
        const firstSlide = getFirstSlide(result.config);
        setCurrentSlide(firstSlide);
        console.log(`Lesson loaded: ${firstSlide?.name}`);
        
        // Update Gemini with lesson context passively - AI gets instructions but doesn't speak yet
        console.log('Lesson context check:', { connected, hasClient: !!client, hasFirstSlide: !!firstSlide });
        if (connected && client && firstSlide) {
          await updateGeminiWithLessonContext(result.config, firstSlide);
          console.log('Lesson context loaded passively');
        } else {
          console.log('Skipping lesson context update - conditions not met');
        }
      } else {
        console.error(`Failed to load lesson ${lessonId}:`, result.error);
      }
    } finally {
      setIsLessonLoading(false);
    }
  }, [connected, client, updateGeminiWithLessonContext]);

  const handleSlideAdvancement = useCallback((slideNumber: number) => {
    console.log(`🎬 HANDLE SLIDE ADVANCEMENT CALLED - attempting to advance to slide ${slideNumber}`);
    
    if (!currentLessonConfig) {
      console.error('❌ Cannot advance slide - no lesson loaded');
      return;
    }

    const nextSlide = getSlideByNumber(currentLessonConfig, slideNumber);
    if (nextSlide) {
      console.log(`✅ SUCCESSFULLY ADVANCING: ${currentSlideNumber} -> ${slideNumber}: ${nextSlide.name}`);
      setCurrentSlideNumber(slideNumber);
      setCurrentSlide(nextSlide);
      
      // Update Gemini with new slide context
      if (connected && client) {
        console.log('🔄 Updating Gemini with new slide context...');
        updateGeminiWithLessonContext(currentLessonConfig, nextSlide);
      } else {
        console.warn('⚠️  Cannot update Gemini context - not connected or no client');
      }
    } else {
      console.error(`❌ Slide ${slideNumber} not found in lesson`);
    }
  }, [currentLessonConfig, connected, client, updateGeminiWithLessonContext, currentSlideNumber]);

  const handleLessonEntryStart = useCallback(async () => {
    console.log('Starting lesson from entry popup...');
    console.log('API Key exists:', !!process.env.REACT_APP_GEMINI_API_KEY);
    console.log('Client exists:', !!client);
    console.log('Connected state:', connected);
    setShowLessonEntry(false);
    
    // Check mic permission and connect
    const hasPermission = await checkMicrophonePermission();
    if (hasPermission) {
      // Permission already granted, connect directly
      try {
        console.log('Permission already granted, attempting connection...');
        
        // Add a small delay to ensure any previous connection is fully closed
        await new Promise(resolve => setTimeout(resolve, 500));
        await connectWithRetry();
        console.log('Connection initiated - session will remain active until you click End Session');
        
        // Load lesson after successful connection
        if (selectedLesson) {
          await loadLesson(selectedLesson);
        }
      } catch (error) {
        console.error('Connection failed:', error);
        if ((error as Error).message?.includes('CLOSING') || (error as Error).message?.includes('CLOSED')) {
          console.log('WebSocket was closing, retrying in 2 seconds...');
          await new Promise(resolve => setTimeout(resolve, 2000));
          try {
            await connectWithRetry();
            console.log('Retry connection successful');
            
            // Load lesson after successful retry connection
            if (selectedLesson) {
              await loadLesson(selectedLesson);
            }
          } catch (retryError) {
            alert('Failed to connect after multiple attempts. Please check your API key and internet connection.');
            console.error('Retry connection error:', retryError);
          }
        } else {
          alert('Failed to connect. Please check your API key and internet connection.');
        }
      }
    } else {
      // Need to request permission
      console.log('Permission not granted, showing permission modal...');
      setShowVoicePermission(true);
    }
  }, [client, connected, checkMicrophonePermission, connectWithRetry, selectedLesson, loadLesson]);

  // 4. EFFECT HOOKS
  useEffect(() => {
    // Configure Pi tutor with Gemini Live model
    setModel("gemini-2.0-flash-live-001");
    setConfig({
      systemInstruction: {
        parts: [{ text: PI_SYSTEM_INSTRUCTION }]
      },
      tools: [{ functionDeclarations: piToolDeclarations }],
      responseModalities: [Modality.AUDIO]
    });
  }, [setConfig, setModel]);

  useEffect(() => {
    if (!client) return;

    // Set up event listeners
    const handleOpen = () => {
      // Start session recording
      sessionRecorder.startSession('intro-fractions-1');
    };

    const handleClose = (event: any) => {
      // Connection state handled by context
      
      // If it wasn't a manual disconnect, try to reconnect
      if (!isManualDisconnect && selectedLesson) {
        setTimeout(() => {
          if (!connected && !isManualDisconnect) {
            console.log('Attempting automatic reconnection...');
            connectWithRetry().catch(error => {
              console.error('Auto-reconnection failed:', error);
            });
          }
        }, 2000); // Wait 2 seconds before reconnecting
      }
    };
    
    const handleError = (error: any) => {
      console.error('Gemini Live error:', error);
    };
    
    const handleSetupComplete = () => {
      console.log('Gemini Live setup complete');
    };

    const handleToolCallEvent = async (toolCall: any) => {
      console.log('🔧 TOOL CALL EVENT RECEIVED:', toolCall);
      
      // Handle multiple function calls
      if (toolCall.functionCalls && toolCall.functionCalls.length > 0) {
        const responses = [];
        
        for (const functionCall of toolCall.functionCalls) {
          console.log(`🛠️  PROCESSING TOOL: ${functionCall.name}`, functionCall.args);
          
          // Special logging for advance_slide calls
          if (functionCall.name === 'advance_slide') {
            console.log('🚀 ADVANCE_SLIDE TOOL CALLED!', {
              current_slide: functionCall.args?.current_slide,
              next_slide: functionCall.args?.next_slide,
              mastery_evidence: functionCall.args?.mastery_evidence
            });
          }
          
          const result = await handleToolCall(functionCall);
          console.log(`✅ TOOL RESULT for ${functionCall.name}:`, result);
          
          if (result.response) {
            responses.push({
              id: functionCall.id,
              name: functionCall.name,
              response: result.response
            });
          }
        }
        
        // Send all responses back to Gemini
        if (responses.length > 0) {
          client.sendToolResponse({
            functionResponses: responses
          });
        }
      }
    };

    client.on('open', handleOpen);
    client.on('close', handleClose);
    client.on('error', handleError);
    client.on('setupcomplete', handleSetupComplete);
    client.on('toolcall', handleToolCallEvent);

    return () => {
      client.off('open', handleOpen);
      client.off('close', handleClose);
      client.off('error', handleError);
      client.off('setupcomplete', handleSetupComplete);
      client.off('toolcall', handleToolCallEvent);
    };
  }, [client, isManualDisconnect, selectedLesson, connected, connectWithRetry]);

  // Listen for slide advancement events from Pi's advance_slide tool
  useEffect(() => {
    const handleAdvanceSlideEvent = (event: CustomEvent) => {
      const { nextSlide, currentSlide, masteryEvidence, validation } = event.detail;
      console.log('🎯 SLIDE ADVANCEMENT EVENT RECEIVED:', {
        currentSlide,
        nextSlide,
        masteryEvidence,
        validation,
        fullDetail: event.detail
      });
      handleSlideAdvancement(nextSlide);
    };

    window.addEventListener('advance-slide', handleAdvanceSlideEvent as EventListener);
    
    return () => {
      window.removeEventListener('advance-slide', handleAdvanceSlideEvent as EventListener);
    };
  }, [handleSlideAdvancement]);

  // Single controlled useEffect for initial interaction trigger
  useEffect(() => {
    // Define the precise conditions for starting the conversation
    const isReadyToStartGreeting = connected && 
                                   currentSlide?.slide_number === 1 && 
                                   problemImage && 
                                   debouncedCanvasData && 
                                   !hasInitialGreetingBeenSent;

    if (isReadyToStartGreeting) {
      console.log("All conditions met for initial interaction. Sending first vision prompt.");

      // Set the flag IMMEDIATELY to prevent this block and other vision useEffect from firing again
      setHasInitialGreetingBeenSent(true);

      // This is now the single, unambiguous trigger to start the conversation
      sendToVisionAPI(problemImage, debouncedCanvasData);
    }
  }, [connected, currentSlide, problemImage, debouncedCanvasData, hasInitialGreetingBeenSent, sendToVisionAPI]);

  // Use effect to sync debounced canvas data (after initial greeting and NOT on slide 1)
  useEffect(() => {
    console.log('Canvas sync check:', {
      hasCanvasData: !!debouncedCanvasData,
      hasProblemImage: !!problemImage,
      isConnected: connected,
      hasClient: !!client,
      hasGreetingBeenSent: hasInitialGreetingBeenSent,
      currentSlideNumber: currentSlide?.slide_number,
      isAfterSlide1: (currentSlide?.slide_number || 0) > 1
    });
    
    // This useEffect ONLY handles canvas updates on slides AFTER slide 1
    // Slide 1 initial greeting is handled exclusively by the initial greeting useEffect
    if (debouncedCanvasData && problemImage && connected && client && hasInitialGreetingBeenSent && (currentSlide?.slide_number || 0) > 1) {
      console.log('📝 Canvas updated on slide', currentSlide?.slide_number, '- sending to vision API');
      
      const timeoutId = setTimeout(() => {
        sendToVisionAPI(problemImage, debouncedCanvasData);
      }, 500);
      
      return () => clearTimeout(timeoutId);
    } else {
      console.log('📝 Canvas sync skipped:', {
        reason: (currentSlide?.slide_number || 0) <= 1 ? 'On slide 1 (handled by initial greeting)' : 'Missing requirements'
      });
    }
  }, [debouncedCanvasData, problemImage, connected, client, hasInitialGreetingBeenSent, sendToVisionAPI, currentSlide]);

  // 5. RETURN STATEMENT
  // Return early states first
  if (showTransition) {
    return (
      <div className="simili-app">
        <LessonTransition 
          isActive={true}
          lessonTitle={transitionLesson}
          onComplete={handleTransitionComplete}
        />
      </div>
    );
  }

  if (showLessonEntry && selectedLesson) {
    return (
      <div className="simili-app">
        <LessonEntryPopup
          isOpen={true}
          lessonTitle={transitionLesson}
          onStart={handleLessonEntryStart}
          onCancel={() => {
            setShowLessonEntry(false);
            setSelectedLesson(null);
          }}
        />
      </div>
    );
  }

  if (!selectedLesson) {
    return (
      <div className="simili-app">
        <LessonHomepage onLessonSelect={handleLessonSelect} />
      </div>
    );
  }

  // Main lesson interface
  return (
    <div className="simili-app">
      <div className="lesson-interface">
        {/* Left Sidebar - Problem Display */}
        <div className="lesson-sidebar">
          <div className="problem-card">
            <ProblemDisplay 
              onImageUpload={handleProblemImageUpload}
              lessonId={selectedLesson}
              currentSlide={currentSlide}
              slideNumber={currentSlideNumber}
              isLessonLoading={isLessonLoading}
            />
          </div>

          {/* Connection Status */}
          <div className="connection-status">
            {connected ? (
              <div className="status-connected">
                <span className="status-dot"></span>
                <span>Pi is listening...</span>
              </div>
            ) : (
              <div className="status-disconnected">
                <span>Not connected</span>
              </div>
            )}
          </div>

          {/* Controls */}
          <div className="lesson-controls">
            <button
              className="teacher-toggle-btn"
              onClick={() => setShowTeacherPanel(!showTeacherPanel)}
            >
              📊 Teacher View
            </button>

            {connected && (
              <button
                className="disconnect-btn"
                onClick={handleDisconnect}
              >
                End Session
              </button>
            )}
          </div>
        </div>

        {/* Main Canvas Area */}
        <div className="canvas-area">
          {/* Drawing Toolbar */}
          <MinimalToolbar
            currentTool={currentTool}
            currentColor={currentColor}
            onToolChange={handleToolChange}
            onColorChange={(color) => setCurrentColor(color)}
            onClear={handleClear}
            onSendToPi={handleManualSendToPi}
          />
          
          <UnifiedCanvas 
            onCanvasChange={handleCanvasChange}
            problemImage={problemImage}
            onSendToPi={handleManualSendToPi}
            currentTool={currentTool}
            currentColor={currentColor}
            onToolChange={handleToolChange}
            onColorChange={(color) => setCurrentColor(color)}
            onClear={handleClear}
            clearTrigger={clearTrigger}
          />
          
          {/* Voice Input Component */}
          <VoiceInput />
          
          {/* Tool Call Feedback */}
          <ToolCallFeedback />
        </div>
      </div>

      {/* Teacher Panel (overlay when open) */}
      <TeacherPanel 
        isOpen={showTeacherPanel}
        onToggle={() => setShowTeacherPanel(!showTeacherPanel)}
      />

      {/* Modal Components */}
      <VoicePermissionModal
        isOpen={showVoicePermission}
        onAllow={handleVoiceAllow}
        onDeny={handleVoiceDeny}
      />
    </div>
  );
}

// Main App with Provider
function App() {
  const apiKey = process.env.REACT_APP_GEMINI_API_KEY || '';
  
  return (
    <LiveAPIProvider options={{ apiKey }}>
      <SimiliApp />
    </LiveAPIProvider>
  );
}

export default App;