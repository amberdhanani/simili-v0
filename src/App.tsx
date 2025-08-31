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
  const [currentSlideNumber, setCurrentSlideNumber] = useState<number>(0);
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
        console.log('Vision API: Invalid image data');
        return;
      }
      
      console.log('🖼️  Sending images to Pi...');
      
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
      
    } catch (error) {
      console.error('Error sending images to vision API:', error);
    }
  }, [client, connected]);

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
  }, [problemImage]);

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
    setSelectedLesson(lessonId);
    setTransitionLesson(lesson?.title || 'Math Adventures');
    setIsManualDisconnect(false);
    // Skip transition and go directly to lesson entry popup
    setShowLessonEntry(true);
    console.log('Showing lesson entry for:', lesson?.title);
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

  const triggerPiGreeting = useCallback(() => {
    if (!client || !connected || hasInitialGreetingBeenSent) {
      return;
    }
    
    console.log('✅ TRIGGERING PI INITIAL GREETING');
    setHasInitialGreetingBeenSent(true);
    // Send a simple prompt to get Pi to start following the system instruction
    client.send({ text: "Begin." });
  }, [client, connected, hasInitialGreetingBeenSent]);

  const handleToolChange = useCallback((tool: 'pencil' | 'eraser' | 'text') => {
    setCurrentTool(tool);
  }, []);

  const handleClear = useCallback(() => {
    setClearTrigger(prev => prev + 1);
  }, []);

  // Lesson management callbacks
  const updateGeminiWithLessonContext = useCallback(async (lessonConfig: LessonConfig, slide: LessonSlide, triggerVisionAfter: boolean = false) => {
    if (!client || !connected) {
      console.log('Cannot update Gemini - not connected');
      return;
    }

    try {
      // Build lesson-aware system instruction - PUT LESSON CONTEXT FIRST
      const lessonContext = generateLessonContext(lessonConfig, slide.slide_number);
      const fullInstruction = `${lessonContext}\n\n${PI_SYSTEM_INSTRUCTION}`;

      console.log(`✅ UPDATING CONTEXT: slide ${slide.slide_number}`);
      console.log(`🔍 FULL SYSTEM INSTRUCTION BEING SENT:`, fullInstruction);
      
      await setConfig({
        systemInstruction: {
          parts: [{ text: fullInstruction }]
        },
        tools: [{ functionDeclarations: piToolDeclarations }],
        responseModalities: [Modality.AUDIO]
      });
      
      // SEQUENTIAL FLOW: After context is updated, trigger vision API if requested
      if (triggerVisionAfter && problemImage) {
        // Vision trigger will happen via sendToVisionAPI
      }
    } catch (error) {
      console.error('Error updating Gemini with lesson context:', error);
    }
  }, [client, connected, setConfig, problemImage]);

  // Setup lesson context when lesson loads (before connection)
  useEffect(() => {
    if (currentLessonConfig && currentSlide) {
      console.log('✅ LESSON CONTEXT SETUP COMPLETE - Setting config before connection');
      // Build the lesson context and set it immediately, even if not connected yet
      const lessonContext = generateLessonContext(currentLessonConfig, currentSlide.slide_number);
      const fullInstruction = `${lessonContext}\n\n${PI_SYSTEM_INSTRUCTION}`;
      
      console.log(`🔍 SETTING CONFIG BEFORE CONNECTION:`, fullInstruction);
      
      setConfig({
        systemInstruction: {
          parts: [{ text: fullInstruction }]
        },
        tools: [{ functionDeclarations: piToolDeclarations }],
        responseModalities: [Modality.AUDIO]
      });
    }
  }, [currentLessonConfig, currentSlide, setConfig]);

  const loadLesson = useCallback(async (lessonId: string) => {
    console.log(`Loading lesson: ${lessonId}`);
    setIsLessonLoading(true);
    setHasInitialGreetingBeenSent(false); // Reset for the new session
    
    try {
      const result = await loadLessonConfig(lessonId);
      
      if (result.success && result.config) {
        setCurrentLessonConfig(result.config);
        setCurrentSlideNumber(0);
        const firstSlide = getFirstSlide(result.config);
        setCurrentSlide(firstSlide);
        console.log(`Lesson loaded: ${firstSlide?.name}`);
        
        // Return the config and slide so they can be used immediately
        return { config: result.config, slide: firstSlide };
      } else {
        console.error(`Failed to load lesson ${lessonId}:`, result.error);
        return null;
      }
    } finally {
      setIsLessonLoading(false);
    }
  }, []);

  const handleSlideAdvancement = useCallback((slideNumber: number) => {
    if (!currentLessonConfig) {
      console.error('❌ No lesson config for slide advancement');
      return;
    }

    const nextSlide = getSlideByNumber(currentLessonConfig, slideNumber);
    if (nextSlide) {
      console.log(`🎬 Advancing: ${currentSlideNumber} → ${slideNumber} (${nextSlide.name})`);
      setCurrentSlideNumber(slideNumber);
      setCurrentSlide(nextSlide);
      
      // SEQUENTIAL FLOW: Update Gemini context first, then trigger vision API
      if (connected && client) {
        updateGeminiWithLessonContext(currentLessonConfig, nextSlide, true);
      } else {
        console.warn('⚠️  Cannot update context - not connected');
      }
    } else {
      console.error(`❌ Slide ${slideNumber} not found in lesson`);
    }
  }, [currentLessonConfig, connected, client, updateGeminiWithLessonContext, currentSlideNumber]);

  const handleLessonEntryStart = useCallback(async () => {
    console.log('🚀 Starting lesson...');
    setShowLessonEntry(false);
    
    // Check mic permission and connect
    const hasPermission = await checkMicrophonePermission();
    if (hasPermission) {
      // Permission already granted, connect directly
      try {
        console.log('Permission already granted, loading lesson first...');
        
        // Load lesson FIRST so we have the proper config before connecting
        if (selectedLesson) {
          const lessonData = await loadLesson(selectedLesson);
          // Build the config directly using the returned lesson data
          if (lessonData && lessonData.config && lessonData.slide) {
            const lessonContext = generateLessonContext(lessonData.config, lessonData.slide.slide_number);
            const fullInstruction = `${lessonContext}\n\n${PI_SYSTEM_INSTRUCTION}`;
            console.log(`🔧 CONNECTING WITH CONFIG:`, fullInstruction);
            
            const connectConfig = {
              systemInstruction: {
                parts: [{ text: fullInstruction }]
              },
              tools: [{ functionDeclarations: piToolDeclarations }],
              responseModalities: [Modality.AUDIO]
            };
            
            // Add a small delay to ensure any previous connection is fully closed
            await new Promise(resolve => setTimeout(resolve, 500));
            // Connect directly with the config - no need to set state first
            await connect(connectConfig);
          }
        } else {
          await connectWithRetry();
        }
        console.log('Connection initiated - session will remain active until you click End Session');
      } catch (error) {
        console.error('Connection failed:', error);
        if ((error as Error).message?.includes('CLOSING') || (error as Error).message?.includes('CLOSED')) {
          console.log('WebSocket was closing, retrying in 2 seconds...');
          await new Promise(resolve => setTimeout(resolve, 2000));
          try {
            await connectWithRetry();
            console.log('Retry connection successful');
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
  }, [checkMicrophonePermission, connectWithRetry, selectedLesson, loadLesson]);

  // 4. EFFECT HOOKS
  useEffect(() => {
    // Configure Pi tutor with Gemini Live model
    setModel("gemini-2.0-flash-live-001");
    // Don't set initial config here - let lesson context handle it
  }, [setModel]);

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

  // Simple useEffect to trigger greeting when lesson starts
  useEffect(() => {
    console.log('🔍 GREETING CHECK:', {
      connected,
      slideNumber: currentSlide?.slide_number,
      slideName: currentSlide?.name,
      hasGreeted: hasInitialGreetingBeenSent
    });
    
    // Trigger greeting when connected, on slide 0, and haven't greeted yet
    if (connected && currentSlide?.slide_number === 0 && !hasInitialGreetingBeenSent) {
      console.log("✅ TRIGGERING INITIAL GREETING FOR SLIDE 0");
      triggerPiGreeting();
    }
  }, [connected, currentSlide, hasInitialGreetingBeenSent, triggerPiGreeting]);

  // Use effect to sync debounced canvas data (only for slides with images)
  useEffect(() => {
    // Only send canvas updates for slides that have images and after initial greeting
    if (debouncedCanvasData && problemImage && connected && client && hasInitialGreetingBeenSent && (currentSlide?.slide_number || 0) > 0) {
      console.log(`🔄 Canvas updated (slide ${currentSlide?.slide_number})`);
      
      const timeoutId = setTimeout(() => {
        sendToVisionAPI(problemImage, debouncedCanvasData);
      }, 500);
      
      return () => clearTimeout(timeoutId);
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