# Lesson System Developer Guide

## Current System Status ✅

**LESSON SYSTEM IS FUNCTIONAL**: Pi receives full JSON lesson context, navigates slides autonomously, and loads real lesson images.

### Key Architecture

```
User Flow: Homepage → Transition → Entry → Gemini + Lesson Loading → Slide Navigation
Technical: JSON lessons → Dynamic system instructions → Tool-based slide advancement
```

### Core Files & Responsibilities

- **`src/App.tsx`**: Lesson state, slide advancement, vision API coordination
- **`src/components/ProblemDisplay.tsx`**: Slide image loading from `/public/assets/`
- **`src/config/lessons/`**: JSON lesson configs + dynamic system instruction generation
- **`src/lib/toolImplementations.ts`**: `advance_slide` tool handler

## How Slide Advancement Works

1. **Pi calls `advance_slide` tool** with evidence → Logged as `🚀 ADVANCE_SLIDE TOOL CALLED!`
2. **Tool dispatches custom event** → Logged as `🎯 SLIDE ADVANCEMENT EVENT RECEIVED:`
3. **`handleSlideAdvancement` executes** → Updates UI & Gemini context

## Common Issues & Solutions

### 🐛 **Race Condition: Double Greetings**
**Symptom**: Pi repeats greeting, no tool calls logged
**Cause**: Multiple `useEffect` hooks calling `sendToVisionAPI` simultaneously
**Fix**: State-driven boundaries - only one useEffect per slide scenario:
```javascript
// Initial greeting: ONLY slide 1
if (conditions && currentSlide?.slide_number === 1) { ... }

// Canvas updates: ONLY slides > 1  
if (conditions && (currentSlide?.slide_number || 0) > 1) { ... }
```

### 🔧 **Tool Calls Not Visible**
**Check**: Console for `🔧 TOOL CALL RECEIVED` - if missing, Pi isn't calling tools
**Debug**: Enhanced logging in `genai-live-client.ts:204` and `App.tsx:435`

### 📷 **Wrong Images Loading**
**Check**: `ProblemDisplay.tsx:57-148` - slide images load from `/public/assets/` with fallback
**Debug**: Look for "Failed to load:" errors in console

## Development Patterns

### ✅ **React Hook Ordering** (CRITICAL)
```javascript
function Component() {
  // 1. STATE HOOKS
  const [state, setState] = useState();
  
  // 2. CUSTOM HOOKS  
  const customHook = useCustomHook();
  
  // 3. MEMOIZED CALLBACKS
  const callback = useCallback(() => {}, [deps]);
  
  // 4. EFFECT HOOKS
  useEffect(() => {}, [deps]);
  
  // 5. RETURN STATEMENT
  return <JSX />;
}
```

### ✅ **useEffect Race Condition Prevention**
- **Identify competing effects**: Multiple useEffect watching same state
- **Apply clear boundaries**: Each effect handles specific state conditions only
- **Avoid timing fixes**: Use explicit state conditions, not `setTimeout`

### ✅ **ESLint Validation** (Build Fails on Warnings)
```bash
npm run build  # Must pass before commits
```
- `react-hooks/exhaustive-deps`: Missing dependencies → infinite re-renders
- `no-unused-vars`: Dead code cleanup
- `no-loop-func`: Unsafe closure patterns

## Technical Debt Fixed

- **AudioWorkletNode Race Condition**: Retry mechanism replaces timing delays
- **Infinite Re-render Loops**: All event handlers wrapped in `useCallback`
- **UI Layout**: Two-column responsive design (sidebar + canvas)
- **Vision API Race Conditions**: State-driven logic boundaries prevent duplicates

## Current Branch Status

- **Main**: Stable foundation with working lesson system
- **Active Development**: Race condition debugging completed
- **Ready for**: Production testing and additional lesson content

---

## Current Status & Next Steps (2025-01-31)

### 🎯 **Issue Being Debugged: Pi Not Responding to Voice Input**

**Problem**: Pi gives initial greeting correctly, but doesn't respond when user says "ready" or "yes"

### ✅ **Root Causes Found & Fixed**:

1. **Race Condition in useEffect Dependencies** 
   - `currentVolume` in dependency array caused infinite re-render loops
   - **Fixed**: Removed `currentVolume` from useEffect dependencies

2. **React State Race Condition in Volume Detection**
   - `onVolume` callback would update state to 0.5449
   - `onData` callback would read stale state (0.0000) 
   - Audio above threshold rejected due to timing mismatch
   - **Fixed**: Replaced `useState` with `useRef` for volume tracking

3. **Multiple VoiceInput Component Instances** 
   - React.StrictMode caused duplicate AudioRecorder instances
   - **Fixed**: Implemented AudioManager singleton pattern

### 🔧 **Current State**:
- **Audio Capture**: ✅ Working (volume detection shows 0.5449 when speaking)
- **Volume Threshold**: ✅ Working (0.01 threshold appropriate) 
- **Infinite Loops**: ✅ Fixed
- **Console Spam**: ✅ Cleaned up
- **Race Conditions**: ✅ Fixed with useRef

### 🧪 **Testing Status**:
**Last Test Results**: Volume detection working correctly, showing high values (0.5449) when user speaks. The race condition fix should now allow audio to be sent to Gemini when user says "ready".

### 📋 **Next Steps for AI Agent**:
1. **Verify the fix works** - Test that Pi responds when user says "ready"
2. **Look for tool call logs** - Should see `🚀 ADVANCE_SLIDE TOOL CALLED!` when user confirms readiness
3. **Test slide progression** - Verify Pi advances to Slide 2 with candy bar image
4. **Remove debug logs** - Clean up volume/audio debug logs once confirmed working

### 🚨 **If Still Not Working**:
- Check for `🎤 Voice detected, sending audio` logs when speaking
- Verify Gemini receives audio: look for `🎤 SENDING TO GEMINI - Chunks: 1 chunks` 
- Check if Pi processes audio: look for tool call events
- May need to investigate Gemini Live API response processing

### 📁 **Key Files Modified**:
- `src/components/VoiceInput.tsx` - Fixed race conditions, implemented singleton pattern
- `src/App.tsx` - Enhanced tool call debugging
- `src/lib/genai-live-client.ts` - Improved tool call logging

---

*For detailed technical history, see git commit messages. This guide focuses on actionable development patterns.*