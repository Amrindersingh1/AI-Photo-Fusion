import React, { useState, useCallback, useMemo } from 'react';
import ImageUploader from './components/ImageUploader';
import ProcessStatusDisplay from './components/ProcessStatusDisplay';
import { ProcessStepInfo, ProcessStatus, CompositionPlan } from './types';
import { MAX_ITERATIONS } from './constants';
import * as geminiService from './services/geminiService';

const initialSteps: ProcessStepInfo[] = [
    { name: '1. Analyze Input Photos', status: ProcessStatus.PENDING },
    { name: '2. Create Scene Reconstruction Plan', status: ProcessStatus.PENDING },
    { name: '3. Isolate Subjects', status: ProcessStatus.PENDING },
    { name: '4. Re-imagine Subject for Composition', status: ProcessStatus.PENDING },
    { name: '5. Create Scene Layout', status: ProcessStatus.PENDING },
    { name: '6. Refine Scene', status: ProcessStatus.PENDING },
    { name: '7. Final Result', status: ProcessStatus.PENDING },
];

type AppState = 'idle' | 'processing' | 'results';

const App: React.FC = () => {
    const [groupPhoto, setGroupPhoto] = useState<{ file: File, base64: string } | null>(null);
    const [personPhoto, setPersonPhoto] = useState<{ file: File, base64: string } | null>(null);
    const [generatedImage, setGeneratedImage] = useState<string | null>(null);
    const [appState, setAppState] = useState<AppState>('idle');
    const [error, setError] = useState<string | null>(null);
    const [steps, setSteps] = useState<ProcessStepInfo[]>(initialSteps);
    const [currentAttempt, setCurrentAttempt] = useState(0);
    const [resetKey, setResetKey] = useState(0);

    // State for intermediate images
    const [personCutoutImage, setPersonCutoutImage] = useState<string | null>(null);
    const [groupCutoutImage, setGroupCutoutImage] = useState<string | null>(null);
    const [layoutImage, setLayoutImage] = useState<string | null>(null);

    const isLoading = appState === 'processing';

    const updateStep = (stepName: string, status: ProcessStatus, details?: string) => {
        setSteps(prevSteps =>
            prevSteps.map(step =>
                step.name === stepName ? { ...step, status, details: details || step.details } : step
            )
        );
    };
    
    const resetState = () => {
        setGroupPhoto(null);
        setPersonPhoto(null);
        setGeneratedImage(null);
        setPersonCutoutImage(null);
        setGroupCutoutImage(null);
        setLayoutImage(null);
        setAppState('idle');
        setError(null);
        setSteps(initialSteps);
        setCurrentAttempt(0);
        setResetKey(prev => prev + 1);
    }

    const downloadImage = () => {
        if (!generatedImage) return;
        const link = document.createElement('a');
        link.href = `data:image/png;base64,${generatedImage}`;
        link.download = 'ai-photo-fusion-result.png';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const handleProcess = useCallback(async () => {
        if (!groupPhoto || !personPhoto) {
            setError("Please upload both photos.");
            return;
        }

        setAppState('processing');
        setError(null);
        setSteps(initialSteps);
        setGeneratedImage(null);
        setPersonCutoutImage(null);
        setGroupCutoutImage(null);
        setLayoutImage(null);
        setCurrentAttempt(0);

        try {
            // Step 1: Analyze (runs once)
            updateStep('1. Analyze Input Photos', ProcessStatus.IN_PROGRESS);
            const analysis = await geminiService.analyzeImages(groupPhoto.base64, personPhoto.base64);
            updateStep('1. Analyze Input Photos', ProcessStatus.COMPLETED, analysis);

            // Step 2: Plan (runs once)
            updateStep('2. Create Scene Reconstruction Plan', ProcessStatus.IN_PROGRESS);
            const plan = await geminiService.planComposition(analysis);
            updateStep('2. Create Scene Reconstruction Plan', ProcessStatus.COMPLETED, `Plan created successfully.`);

            if (!plan) throw new Error("Composition plan could not be generated.");

            // Step 3: Isolate Subjects (run in parallel)
            updateStep('3. Isolate Subjects', ProcessStatus.IN_PROGRESS);
            const [personCutoutBase64, groupCutoutsBase64] = await Promise.all([
                geminiService.isolatePerson(personPhoto.base64),
                geminiService.isolateGroup(groupPhoto.base64)
            ]);
            setPersonCutoutImage(personCutoutBase64);
            setGroupCutoutImage(groupCutoutsBase64);
            updateStep('3. Isolate Subjects', ProcessStatus.COMPLETED);

            // Step 4: Re-imagine Subject
            updateStep('4. Re-imagine Subject for Composition', ProcessStatus.IN_PROGRESS);
            const reimaginedPersonBase64 = await geminiService.reimagineSubject(personCutoutBase64, plan);
            updateStep('4. Re-imagine Subject for Composition', ProcessStatus.COMPLETED);

            // Step 5: Create Layout (runs once)
            updateStep('5. Create Scene Layout', ProcessStatus.IN_PROGRESS);
            const layoutImageBase64 = await geminiService.createLayout(reimaginedPersonBase64, groupCutoutsBase64, plan);
            setLayoutImage(layoutImageBase64);
            updateStep('5. Create Scene Layout', ProcessStatus.COMPLETED);

            // Step 6: Refinement Loop (Refine -> Validate -> Learn)
            updateStep('6. Refine Scene', ProcessStatus.IN_PROGRESS);
            let currentFeedback: string | undefined = undefined;

            for (let i = 0; i <= MAX_ITERATIONS; i++) {
                const attempt = i + 1;
                setCurrentAttempt(attempt);
                
                const attemptText = `(Attempt ${attempt}/${MAX_ITERATIONS + 1})`;
                
                updateStep('6. Refine Scene', ProcessStatus.IN_PROGRESS, `Refining scene... ${attemptText}`);
                const { image: newImage } = await geminiService.refineScene(layoutImageBase64, plan, currentFeedback);
                setGeneratedImage(newImage);

                updateStep('6. Refine Scene', ProcessStatus.IN_PROGRESS, `Validating scene... ${attemptText}`);
                const validationResult = await geminiService.validateImage(groupPhoto.base64, personPhoto.base64, newImage);
                
                if (validationResult.is_consistent) {
                    updateStep('6. Refine Scene', ProcessStatus.COMPLETED, `Scene passed validation! ${attemptText}`);
                    updateStep('7. Final Result', ProcessStatus.COMPLETED, 'Process finished successfully.');
                    setAppState('results');
                    return;
                } else {
                    currentFeedback = validationResult.feedback;
                    const failureMsg = `Validation FAILED ${attemptText}. Preparing for refinement...`;
                    updateStep('6. Refine Scene', ProcessStatus.IN_PROGRESS, failureMsg);
                    
                    if (i === MAX_ITERATIONS) {
                        setError(`Max refinements reached. Using last generated image despite validation failure.`);
                        updateStep('6. Refine Scene', ProcessStatus.FAILED, `Failed to produce a consistent image after ${MAX_ITERATIONS + 1} attempts.`);
                        updateStep('7. Final Result', ProcessStatus.FAILED, 'Process finished with errors.');
                    }
                }
            }

        } catch (err) {
            console.error(err);
            const errorMessage = err instanceof Error ? err.message : "An unknown error occurred.";
            setError(errorMessage);
            setSteps(prev => prev.map(s => s.status === ProcessStatus.IN_PROGRESS ? { ...s, status: ProcessStatus.FAILED, details: errorMessage } : s));
            setSteps(prev => prev.map(s => s.name.startsWith('7.') && s.status === ProcessStatus.PENDING ? { ...s, status: ProcessStatus.FAILED } : s));

        } finally {
            setAppState('results');
        }
    }, [groupPhoto, personPhoto]);

    const isFuseDisabled = !groupPhoto || !personPhoto || isLoading;

    const processingStatusText = useMemo(() => {
        const activeStep = steps.find(s => s.status === ProcessStatus.IN_PROGRESS);
        if (!activeStep) return "Initializing...";
        const stepName = activeStep.name.split('. ')[1];
        if (stepName === 'Refine Scene') {
            return `Refining Scene (Attempt ${currentAttempt}/${MAX_ITERATIONS + 1})...`;
        }
        return `${stepName}...`;
    }, [steps, currentAttempt]);

    return (
        <div className="min-h-screen bg-gray-900 text-gray-200 font-sans p-4 sm:p-6 lg:p-8 transition-all duration-500">
            <div className="max-w-7xl mx-auto">
                <header className="text-center mb-10">
                    <h1 className="text-4xl sm:text-5xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-indigo-600">
                        AI Photo Fusion
                    </h1>
                    <p className="mt-2 text-lg text-gray-400">Seamlessly merge people into photos with iterative AI validation.</p>
                </header>

                <main>
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                        {/* Left Column: Inputs & Controls */}
                        <div className="lg:col-span-1 space-y-6">
                             <div className="bg-gray-800/50 p-6 rounded-xl border border-gray-700">
                                <h2 className="text-xl font-bold mb-4 text-indigo-400">1. Upload Images</h2>
                                <div className="space-y-4">
                                    <ImageUploader key={`group-${resetKey}`} id="group-photo-uploader" title="Group or Background Photo" onImageUpload={(file, base64) => setGroupPhoto({ file, base64 })} disabled={isLoading}/>
                                    <ImageUploader key={`person-${resetKey}`} id="person-photo-uploader" title="Photo of Person to Add" onImageUpload={(file, base64) => setPersonPhoto({ file, base64 })} disabled={isLoading}/>
                                </div>
                            </div>
                             <div className="bg-gray-800/50 p-6 rounded-xl border border-gray-700">
                                <h2 className="text-xl font-bold mb-4 text-indigo-400">2. Start Process</h2>
                                <button
                                    onClick={handleProcess}
                                    disabled={isFuseDisabled}
                                    className="w-full bg-indigo-600 text-white font-bold py-3 px-4 rounded-lg hover:bg-indigo-700 disabled:bg-indigo-600/50 disabled:cursor-not-allowed transition-all flex items-center justify-center shadow-lg shadow-indigo-900/50 disabled:shadow-none animate-pulse disabled:animate-none"
                                >
                                    {isLoading ? (
                                        <>
                                            <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                            </svg>
                                            Processing...
                                        </>
                                    ) : (
                                        'Fuse Photos'
                                    )}
                                </button>
                                {appState === 'results' && (
                                  <div className="grid grid-cols-2 gap-4 mt-4">
                                    <button
                                          onClick={resetState}
                                          className="w-full bg-gray-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-gray-700 transition-colors"
                                      >
                                          Start Over
                                      </button>
                                      <button
                                        onClick={downloadImage}
                                        disabled={!generatedImage || !!error}
                                        className="w-full bg-green-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-green-700 disabled:bg-gray-600/50 disabled:cursor-not-allowed transition-colors flex items-center justify-center"
                                      >
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 mr-2" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm3.293-7.707a1 1 0 011.414 0L9 10.586V3a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z" clipRule="evenodd" /></svg>
                                        Download
                                      </button>
                                  </div>
                                )}
                            </div>
                        </div>

                        {/* Right Column: Results & Logs */}
                        <div className="lg:col-span-2">
                             <div className="bg-gray-800/50 p-6 rounded-xl border border-gray-700 min-h-full">
                                <h2 className="text-xl font-bold mb-4 text-indigo-400">3. Result & Process Log</h2>
                                
                                {appState === 'idle' && (
                                  <div className="w-full h-[500px] bg-gray-800 rounded-lg flex flex-col items-center justify-center text-gray-500 mb-6 transition-all duration-300">
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-16 w-16 mb-4 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
                                    <h3 className="text-xl font-bold text-gray-400">Your Masterpiece Awaits</h3>
                                    <p className="mt-2 text-center max-w-sm">Upload a group photo and a photo of the person you want to add. The AI will handle the rest.</p>
                                  </div>
                                )}
                                
                                {appState === 'processing' && (
                                     <div className="w-full h-[500px] bg-gray-800 rounded-lg flex flex-col items-center justify-center text-gray-500 mb-6 transition-all duration-300">
                                        <div className="animate-spin h-12 w-12 text-indigo-400 rounded-full border-4 border-indigo-400 border-t-transparent mb-4"></div>
                                        <h3 className="text-xl font-bold text-indigo-400">{processingStatusText}</h3>
                                        <p className="mt-2 text-center max-w-sm">The AI is working its magic. This may take a few moments.</p>
                                     </div>
                                )}

                                {appState === 'results' && (
                                  <div className="mb-6 transition-opacity duration-500">
                                     {error && <div className="bg-yellow-900/50 border border-yellow-700 text-yellow-300 p-4 rounded-lg mb-4">{error}</div>}
                                     {generatedImage ? (
                                        <img src={`data:image/png;base64,${generatedImage}`} alt={`Generated Result`} className="w-full rounded-lg shadow-lg" />
                                     ) : (
                                         <div className="w-full h-[500px] bg-gray-800 rounded-lg flex items-center justify-center text-gray-500">
                                             <p>Something went wrong. No image was generated.</p>
                                         </div>
                                     )}
                                  </div>
                                )}
                                
                                {appState !== 'idle' && (
                                <div className="space-y-1">
                                    {(personCutoutImage || groupCutoutImage || layoutImage) && (
                                      <details className="bg-gray-900/50 rounded-lg p-3 my-4 cursor-pointer">
                                          <summary className="font-semibold text-gray-400">See AI Process</summary>
                                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mt-4 border-t border-gray-700 pt-4">
                                              {personCutoutImage && (
                                                  <div>
                                                      <p className="text-sm text-center text-gray-400 mb-1">Person Cutout</p>
                                                      <img src={`data:image/png;base64,${personCutoutImage}`} alt="Person Cutout" className="w-full rounded-md bg-gray-700/50 p-1" />
                                                  </div>
                                              )}
                                              {groupCutoutImage && (
                                                  <div>
                                                      <p className="text-sm text-center text-gray-400 mb-1">Group Cutout</p>
                                                      <img src={`data:image/png;base64,${groupCutoutImage}`} alt="Group Cutout" className="w-full rounded-md bg-gray-700/50 p-1" />
                                                  </div>
                                              )}
                                              {layoutImage && (
                                                  <div>
                                                      <p className="text-sm text-center text-gray-400 mb-1">Scene Layout</p>
                                                      <img src={`data:image/png;base64,${layoutImage}`} alt="Scene Layout" className="w-full rounded-md bg-gray-700/50 p-1" />
                                                  </div>
                                              )}
                                          </div>
                                      </details>
                                    )}
                                    {steps.filter(s => s.status !== ProcessStatus.PENDING).map((step, index, arr) => (
                                        <ProcessStatusDisplay key={index} step={step} isLast={index === arr.length - 1} />
                                    ))}
                                </div>
                                )}
                            </div>
                        </div>
                    </div>
                </main>
            </div>
        </div>
    );
};

export default App;