import { GoogleGenAI, Type, Modality, Part } from "@google/genai";
import { MODEL_ANALYSIS_VALIDATION, MODEL_COMPOSITE } from '../constants';
import { ValidationResult, CompositionPlan } from '../types';

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });

const getMimeType = (base64: string): string | null => {
    const signatures: {[key: string]: string} = {
        'R0lGOD': 'image/gif',
        'iVBORw0KGgo': 'image/png',
        '/9j/': 'image/jpeg',
        'UklGR': 'image/webp',
    };
    for (let signature in signatures) {
        if (base64.startsWith(signature)) {
            return signatures[signature];
        }
    }
    return 'image/png'; // Default
}

export const analyzeImages = async (groupPhotoBase64: string, personPhotoBase64: string): Promise<string> => {
  const groupMime = getMimeType(groupPhotoBase64);
  const personMime = getMimeType(personPhotoBase64);

  const response = await ai.models.generateContent({
    model: MODEL_ANALYSIS_VALIDATION,
    contents: [
        { text: "You are an expert photography analyst. Analyze the two attached images.\nFor the 'Group Photo':\n1. Describe the lighting (e.g., soft, hard, direction), camera angle, and overall scene context (e.g., 'studio portrait', 'beach photo').\n2. Identify the people visible.\n\nFor the 'Person Photo':\n1. Describe the person visible.\n\nProvide a concise summary. This analysis will be used by another AI to create a new composite image containing all individuals." },
        { inlineData: { mimeType: groupMime!, data: groupPhotoBase64 } },
        { text: "End of Group Photo. Now, the Person Photo:"},
        { inlineData: { mimeType: personMime!, data: personPhotoBase64 } },
      ],
  });
  return response.text;
};

export const planComposition = async (analysis: string): Promise<CompositionPlan> => {
  let promptText = `Based on the following photo analysis, create a detailed JSON plan to create a NEW, photorealistic group photo that includes the person from the 'Person Photo' along with everyone from the 'Group Photo'. The plan is for a full scene reconstruction, not just an insertion. The JSON object must strictly follow the provided schema.

ANALYSIS:
${analysis}`;

  const response = await ai.models.generateContent({
    model: MODEL_ANALYSIS_VALIDATION,
    contents: [{ text: promptText }],
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
            sceneDescription: { type: Type.STRING, description: "Describe the new background/scene. This should be inspired by the original group photo's context (e.g., 'A clean, off-white studio background')." },
            subjectArrangement: { type: Type.STRING, description: "Describe how ALL subjects (original group + new person) should be arranged naturally in the new scene (e.g., 'Arrange in two rows, place the new person in the back row between...')." },
            lightingStyle: { type: Type.STRING, description: "Critically analyze the lighting in the original group photo from the analysis. Describe the new lighting style for the entire scene, specifically matching the direction (e.g., frontal, side, top-down) and softness (e.g., soft, hard, diffused) of the original. Be specific, for example: 'Soft, diffused frontal lighting from a large source, matching the original photo's studio look' or 'Warm, late afternoon sunlight coming from the left, matching the original outdoor photo.'" },
            cameraPerspective: { type: Type.STRING, description: "Describe the camera angle and shot for the new photo (e.g., 'A straight-on, eye-level medium group shot')." },
            overallStyle: { type: Type.STRING, description: "Describe the final aesthetic goal (e.g., 'A sharp, professional-looking portrait with consistent color grading and natural skin tones.')." },
            newPersonDetails: { 
              type: Type.STRING, 
              description: "Critically analyze the attire, mood, and poses of the people in the 'Group Photo' from the analysis. Synthesize this with the appearance of the person in the 'Person Photo'. Generate a highly specific description for the new person that will ensure they blend in seamlessly. This must include: 1. **Attire**: Suggest clothing that matches the group's formality and context (e.g., 'wearing a dark formal suit and tie', 'wearing casual summer clothes like a polo shirt and shorts'). Explicitly state if the original clothing needs to be changed. 2. **Pose and Body View**: Analyze the dynamism and interaction of the group. If the group is static and posed, suggest a similar formal pose. If the group is dynamic, laughing, or interacting, suggest a pose that complements this action (e.g., 'leaning in slightly towards the group', 'laughing along with others', 'gesturing in a way that joins the conversation'). Describe a natural body view (e.g., 'full-body view, standing with a slight lean', 'mid-shot, sitting on the couch'). 3. **Action/Expression**: Describe a suitable expression or subtle action that matches the group's mood (e.g., 'smiling warmly', 'laughing', 'looking towards the main subject'). The goal is maximum photorealism and social integration."
            },
        },
        required: ["sceneDescription", "subjectArrangement", "lightingStyle", "cameraPerspective", "overallStyle", "newPersonDetails"],
      },
    },
  });

  const jsonText = response.text;
  return JSON.parse(jsonText) as CompositionPlan;
};

export const isolatePerson = async (personPhotoBase64: string): Promise<string> => {
    const personMime = getMimeType(personPhotoBase64);
    
    const response = await ai.models.generateContent({
        model: MODEL_COMPOSITE,
        contents: [
            { inlineData: { mimeType: personMime!, data: personPhotoBase64 } },
            { text: `You are an expert photo editor. Your task is to perfectly isolate the person from the provided image. Remove the original background entirely and replace it with a transparent one. The output MUST be a PNG image with a transparent background. Do not add any extra elements. Only the main person should be visible.`}
        ],
        config: {
            responseModalities: [Modality.IMAGE],
        }
    });

    if (!response.candidates || response.candidates.length === 0) {
        if (response.promptFeedback && response.promptFeedback.blockReason) {
            throw new Error(`Failed to isolate person. Request was blocked: ${response.promptFeedback.blockReason}.`);
        }
        throw new Error("Failed to isolate person. The model did not return any candidates.");
    }

    const candidate = response.candidates[0];

    if (candidate.finishReason && candidate.finishReason !== 'STOP' && candidate.finishReason !== 'MAX_TOKENS') {
        throw new Error(`Failed to isolate person. Generation stopped for reason: ${candidate.finishReason}`);
    }

    if (!candidate.content || !candidate.content.parts || candidate.content.parts.length === 0) {
        throw new Error("Failed to isolate person. The model returned a candidate with no content parts.");
    }

    const firstPart = candidate.content.parts[0];
    if (firstPart && firstPart.inlineData) {
        return firstPart.inlineData.data;
    }

    throw new Error("Failed to isolate person. The model did not return an image.");
};

export const isolateGroup = async (groupPhotoBase64: string): Promise<string> => {
    const groupMime = getMimeType(groupPhotoBase64);
    
    const response = await ai.models.generateContent({
        model: MODEL_COMPOSITE,
        contents: [
            { inlineData: { mimeType: groupMime!, data: groupPhotoBase64 } },
            { text: `You are an expert photo editor. Your task is to perfectly isolate ALL people from the provided image. Remove the original background entirely and replace it with a transparent one. The output MUST be a PNG image with a transparent background. Do not add any extra elements. Only the people from the original photo should be visible.`}
        ],
        config: {
            responseModalities: [Modality.IMAGE],
        }
    });

    if (!response.candidates || response.candidates.length === 0) {
        if (response.promptFeedback && response.promptFeedback.blockReason) {
            throw new Error(`Failed to isolate group. Request was blocked: ${response.promptFeedback.blockReason}.`);
        }
        throw new Error("Failed to isolate group. The model did not return any candidates.");
    }

    const candidate = response.candidates[0];

    if (candidate.finishReason && candidate.finishReason !== 'STOP' && candidate.finishReason !== 'MAX_TOKENS') {
        throw new Error(`Failed to isolate group. Generation stopped for reason: ${candidate.finishReason}`);
    }

    if (!candidate.content || !candidate.content.parts || candidate.content.parts.length === 0) {
        throw new Error("Failed to isolate group. The model returned a candidate with no content parts.");
    }

    const firstPart = candidate.content.parts[0];
    if (firstPart && firstPart.inlineData) {
        return firstPart.inlineData.data;
    }

    throw new Error("Failed to isolate group. The model did not return an image.");
};

export const reimagineSubject = async (personCutoutBase64: string, plan: CompositionPlan): Promise<string> => {
    const personMime = 'image/png';

    const prompt = `You are a skilled digital artist specializing in character composition. You will be given a 'cutout' image of a person on a transparent background. Your task is to create a new body, pose, and clothing for this person according to the provided instructions, while keeping their original head and face perfectly intact.

**CRITICAL, NON-NEGOTIABLE RULES:**
1.  **DO NOT CHANGE THE FACE:** You MUST use the subject's exact face and head from the input image. DO NOT alter, regenerate, or re-imagine their face, hair, or facial features in any way. Your task is to seamlessly attach the original head to a new body that matches the instructions. This is the most important rule; failure to follow it makes the output useless.
2.  **FOLLOW INSTRUCTIONS:** You must create a new body, pose, and attire to match the following description: **${plan.newPersonDetails}**. Pay close attention to any instructions about dynamic or interactive poses to ensure the subject looks like a natural part of the group, not a static addition.
3.  **FULL BODY / CORRECT VIEW:** The output image should be a full-body view (or as described in the instructions) of the person.
4.  **TRANSPARENT BACKGROUND:** The final image MUST have a transparent background (PNG format). Do not add any background or shadows.`;

    const response = await ai.models.generateContent({
        model: MODEL_COMPOSITE,
        contents: [
            { inlineData: { mimeType: personMime, data: personCutoutBase64 } },
            { text: prompt },
        ],
        config: {
            responseModalities: [Modality.IMAGE],
        }
    });

    if (!response.candidates || response.candidates.length === 0) {
        if (response.promptFeedback && response.promptFeedback.blockReason) {
            throw new Error(`Failed to re-imagine subject. Request was blocked: ${response.promptFeedback.blockReason}.`);
        }
        throw new Error("Failed to re-imagine subject. The model did not return any candidates.");
    }
    
    const candidate = response.candidates[0];

    if (candidate.finishReason && candidate.finishReason !== 'STOP' && candidate.finishReason !== 'MAX_TOKENS') {
        throw new Error(`Failed to re-imagine subject. Generation stopped for reason: ${candidate.finishReason}`);
    }

    if (!candidate.content || !candidate.content.parts || candidate.content.parts.length === 0) {
        throw new Error("Failed to re-imagine subject. The model returned a candidate with no content parts.");
    }

    const firstPart = candidate.content.parts[0];
    if (firstPart && firstPart.inlineData) {
        return firstPart.inlineData.data;
    }

    throw new Error("Failed to re-imagine subject. The model did not return an image.");
};

export const createLayout = async (
  personCutoutBase64: string,
  groupCutoutsBase64: string,
  plan: CompositionPlan
): Promise<string> => {
  const personMime = 'image/png';
  const groupMime = 'image/png';

  const prompt = `You are a digital layout artist. Your task is to combine two images with transparent backgrounds into a single layout.
- The first image provided is the "base" image, containing a group of people.
- The second image provided is the "person to add".

**Your instructions are:**
1.  Take the base image (the group).
2.  Add the "person to add" to it. You MUST position them according to this rule: **${plan.subjectArrangement}**. This is the most important step.
3.  Ensure the relative scale of all people is correct and believable.
4.  Place the final combined group of people onto a new, plain, neutral gray background (#808080).

**DO NOT:**
- Do not add any lighting, shadows, or other photorealistic effects. This is a rough layout only.
- Do not change the appearance of any of the people.`;

  const response = await ai.models.generateContent({
    model: MODEL_COMPOSITE,
    contents: [
      // Base image first
      { inlineData: { mimeType: groupMime, data: groupCutoutsBase64 } },
      // Image to add second
      { inlineData: { mimeType: personMime, data: personCutoutBase64 } },
      // Instructions last
      { text: prompt },
    ],
    config: {
      // Expect both image and text for robust error handling
      responseModalities: [Modality.IMAGE, Modality.TEXT],
    },
  });
  
  let layoutImageBase64: string | null = null;
  let textResponse: string | null = null;
  
  if (!response.candidates || response.candidates.length === 0) {
      if (response.promptFeedback && response.promptFeedback.blockReason) {
            throw new Error(`Failed to create scene layout. Request was blocked: ${response.promptFeedback.blockReason}.`);
      }
      throw new Error("Failed to create scene layout. No candidates returned from the model.");
  }
  const candidate = response.candidates[0];

  if (candidate.finishReason && candidate.finishReason !== 'STOP' && candidate.finishReason !== 'MAX_TOKENS') {
      throw new Error(`Failed to create scene layout. Generation stopped for reason: ${candidate.finishReason}`);
  }

  for (const part of candidate.content.parts) {
      if (part.inlineData) {
          layoutImageBase64 = part.inlineData.data;
      } else if (part.text) {
          textResponse = part.text;
      }
  }

  if (layoutImageBase64) {
    return layoutImageBase64;
  }

  if (textResponse) {
    throw new Error(`Failed to create scene layout. The model responded with text: "${textResponse}"`);
  } else {
    throw new Error("Failed to create scene layout. The model did not return an image and gave no reason.");
  }
};


export const refineScene = async (
  layoutImageBase64: string,
  plan: CompositionPlan,
  feedback?: string
): Promise<{ image: string, text: string }> => {
  const layoutMime = getMimeType(layoutImageBase64);

  let prompt = `You are a master photo compositor and retoucher. Your task is to transform the provided rough layout image (which has people placed on a neutral gray background) into a final, photorealistic photograph.

You MUST follow these instructions precisely:`;

  if (feedback) {
    prompt += `\n\n**IMPORTANT: A previous attempt failed. You MUST correct the following issues:**\n- ${feedback}`;
  }

  prompt += `

**Execution Plan:**

1.  **Replace Background:** Completely remove the neutral gray background and replace it with the following scene: **"${plan.sceneDescription}"**.
2.  **Apply Lighting & Shadows:** The lighting for the entire scene must be: **"${plan.lightingStyle}"**. Apply this lighting consistently to all subjects. Add realistic highlights and shadows on the subjects and cast appropriate shadows onto the new background/ground plane.
3.  **Match Overall Style:** The final image must have the following aesthetic: **"${plan.overallStyle}"**. The camera should be positioned as: **"${plan.cameraPerspective}"**.
4.  **Seamless Integration:** All subjects must be perfectly blended into the new scene. Their edges must be soft and natural, not sharp or giving a "cut-out" effect.

**CRITICAL RULE: DO NOT CHANGE THE LAYOUT.**
The subjects are already positioned and scaled correctly in the layout image. DO NOT change their positions, arrangement, or relative scale. Your only job is to replace the background and apply photorealistic effects to integrate them into the new scene.`;

  const response = await ai.models.generateContent({
    model: MODEL_COMPOSITE,
    contents: [
        { inlineData: { mimeType: layoutMime!, data: layoutImageBase64 } },
        { text: prompt },
      ],
    config: {
        responseModalities: [Modality.IMAGE, Modality.TEXT],
    },
  });

  let newImageBase64: string | null = null;
  let textResponse = "No textual response from model.";

   if (!response.candidates || response.candidates.length === 0) {
        if (response.promptFeedback && response.promptFeedback.blockReason) {
            throw new Error(`Image refinement failed. Request was blocked: ${response.promptFeedback.blockReason}.`);
        }
      throw new Error("Image refinement failed. No candidates returned from the model.");
  }

  const candidate = response.candidates[0];

    if (candidate.finishReason && candidate.finishReason !== 'STOP' && candidate.finishReason !== 'MAX_TOKENS') {
        throw new Error(`Image refinement failed. Generation stopped for reason: ${candidate.finishReason}`);
    }

    if (!candidate.content || !candidate.content.parts || candidate.content.parts.length === 0) {
        throw new Error("Image refinement failed. The model returned a candidate with no content parts.");
    }

  for (const part of candidate.content.parts) {
      if (part.inlineData) {
          newImageBase64 = part.inlineData.data;
      } else if (part.text) {
          textResponse = part.text;
      }
  }

  if (!newImageBase64) {
      throw new Error("Image refinement failed. The model did not return an image.");
  }
  
  return { image: newImageBase64, text: textResponse };
};

export const validateImage = async (
  originalGroupBase64: string,
  personToAddBase64: string,
  compositeImageBase64: string
): Promise<ValidationResult> => {
  const groupMime = getMimeType(originalGroupBase64);
  const personMime = getMimeType(personToAddBase64);
  const compositeMime = getMimeType(compositeImageBase64);

  const response = await ai.models.generateContent({
    model: MODEL_ANALYSIS_VALIDATION,
    contents: [
        { text: `You are a meticulous QA inspector for an AI photo composition tool. You must analyze three images:
- Image #1: The original photo of a group.
- Image #2: The photo of a person who was supposed to be added to the group.
- Image #3: The final composite image.

Your task is to critically evaluate if the final image (Image #3) successfully combines ALL people from Image #1 AND a new, realistic version of the person from Image #2 into a cohesive photo. Be extremely critical.

Provide your response ONLY as a JSON object matching the schema. In your 'feedback', answer these questions specifically:
1.  **All People Included:** Does the final image (Image #3) contain EVERYONE from the original group (Image #1) AND the new person?
2.  **Identity Preservation:** Does the person added in Image #3 have the EXACT SAME FACE as the person in Image #2? This is the most critical check. The face should not be a re-interpretation; it should look like the original face was directly composited onto a new body. Any change to the face is an automatic failure.
3.  **Composition:** Are all the people arranged in a natural and believable way as described?
4.  **Consistency:** Is the lighting, scale, and overall style consistent across all people in the final image?
5.  **Realism:** Does the final image look like a real photograph, free of obvious AI artifacts or "cut-out" effects?` },
        { text: "Image #1: Original Group" },
        { inlineData: { mimeType: groupMime!, data: originalGroupBase64 } },
        { text: "Image #2: Person to Add" },
        { inlineData: { mimeType: personMime!, data: personToAddBase64 } },
        { text: "Image #3: Final Composite" },
        { inlineData: { mimeType: compositeMime!, data: compositeImageBase64 } },
      ],
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          is_consistent: { type: Type.BOOLEAN, description: "True only if ALL validation checks pass with high confidence. It MUST be false if anyone is missing or the person's identity is not preserved." },
          feedback: { type: Type.STRING, description: "Detailed feedback addressing all the specific questions. Focus on actionable advice for improvement based on visual evidence." },
        },
        required: ["is_consistent", "feedback"],
      },
    },
  });
  
  const jsonText = response.text;
  return JSON.parse(jsonText) as ValidationResult;
};