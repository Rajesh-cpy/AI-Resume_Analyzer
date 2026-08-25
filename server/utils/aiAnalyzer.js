import dotenv from "dotenv";

dotenv.config();

/*
|--------------------------------------------------------------------------
| Gemini Response Schema
|--------------------------------------------------------------------------
*/

const responseSchema = {
  type: "OBJECT",

  properties: {
    resume_skills: {
      type: "ARRAY",
      items: {
        type: "STRING",
      },
    },

    job_description_skills: {
      type: "ARRAY",
      items: {
        type: "STRING",
      },
    },

    skills_in_jd_missing_from_resume: {
      type: "ARRAY",
      items: {
        type: "STRING",
      },
    },

    skills_in_resume_not_in_jd: {
      type: "ARRAY",
      items: {
        type: "STRING",
      },
    },

    ats_optimization_tips: {
      type: "ARRAY",
      items: {
        type: "STRING",
      },
    },

    overall_assessment: {
      type: "STRING",
    },
  },

  required: [
    "resume_skills",
    "job_description_skills",
    "skills_in_jd_missing_from_resume",
    "skills_in_resume_not_in_jd",
    "ats_optimization_tips",
    "overall_assessment",
  ],
};

/*
|--------------------------------------------------------------------------
| Build Gemini Prompt
|--------------------------------------------------------------------------
*/

const buildPrompt = (resumeText, jobDescription) => `
You are an ATS resume analyzer.

Compare the resume against the job description.

Return ONLY one valid JSON object matching the provided response schema.

Do NOT:
- use Markdown
- use code fences
- add explanations outside JSON
- invent skills
- repeat duplicate skills

Analyze these six things:

1. Skills explicitly found in the resume.
2. Skills explicitly required by the job description.
3. Required JD skills missing from the resume.
4. Resume skills that are not required by the JD.
5. Practical ATS optimization tips.
6. A concise overall assessment.

For skill matching, consider common equivalent names such as:
- JavaScript and JS
- Node.js and Node
- React.js and React
- MongoDB and Mongo
- SQL and Structured Query Language

Keep arrays concise and avoid unnecessary sentences.

RESUME:
${resumeText}

JOB DESCRIPTION:
${jobDescription}
`;

/*
|--------------------------------------------------------------------------
| Utility: Normalize Gemini JSON
|--------------------------------------------------------------------------
*/

const cleanJsonText = (text) => {
  if (!text || typeof text !== "string") {
    return "";
  }

  let cleaned = text.trim();

  // Remove ```json ... ``` if Gemini accidentally returns Markdown.
  if (cleaned.startsWith("```")) {
    cleaned = cleaned
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
  }

  return cleaned;
};

/*
|--------------------------------------------------------------------------
| Utility: Parse JSON Safely
|--------------------------------------------------------------------------
*/

const parseGeminiJson = (rawText) => {
  const cleaned = cleanJsonText(rawText);

  if (!cleaned) {
    throw new Error("Gemini returned an empty response.");
  }

  try {
    return JSON.parse(cleaned);
  } catch (error) {
    console.error("Gemini JSON parsing failed.");
    console.error("Raw Gemini response:");
    console.error(cleaned);

    throw new Error(
      "Gemini returned an invalid or incomplete JSON response."
    );
  }
};

/*
|--------------------------------------------------------------------------
| Utility: Normalize Final Report
|--------------------------------------------------------------------------
*/

const normalizeReport = (report) => {
  if (!report || typeof report !== "object") {
    throw new Error("Gemini returned an invalid report.");
  }

  return {
    resume_skills: Array.isArray(report.resume_skills)
      ? report.resume_skills
      : [],

    job_description_skills: Array.isArray(
      report.job_description_skills
    )
      ? report.job_description_skills
      : [],

    skills_in_jd_missing_from_resume: Array.isArray(
      report.skills_in_jd_missing_from_resume
    )
      ? report.skills_in_jd_missing_from_resume
      : [],

    skills_in_resume_not_in_jd: Array.isArray(
      report.skills_in_resume_not_in_jd
    )
      ? report.skills_in_resume_not_in_jd
      : [],

    ats_optimization_tips: Array.isArray(
      report.ats_optimization_tips
    )
      ? report.ats_optimization_tips
      : [],

    overall_assessment:
      typeof report.overall_assessment === "string"
        ? report.overall_assessment
        : "",
  };
};

/*
|--------------------------------------------------------------------------
| Call Gemini
|--------------------------------------------------------------------------
*/

const callGemini = async (
  apiKey,
  resumeText,
  jobDescription,
  maxOutputTokens
) => {
  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, 45000);

  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      {
        method: "POST",

        signal: controller.signal,

        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },

        body: JSON.stringify({
          contents: [
            {
              role: "user",

              parts: [
                {
                  text: buildPrompt(
                    resumeText,
                    jobDescription
                  ),
                },
              ],
            },
          ],

          generationConfig: {
            /*
             * Deterministic output is better for an
             * ATS analysis response.
             */
            temperature: 0,

            /*
             * Tell Gemini explicitly that we expect JSON.
             */
            responseMimeType: "application/json",

            /*
             * Force the structure of the response.
             */
            responseSchema,

            /*
             * Gemini 2.5 Flash can spend tokens on thinking.
             * We don't need reasoning tokens for this task.
             */
            thinkingConfig: {
              thinkingBudget: 0,
            },

            /*
             * 2000 was unnecessarily restrictive and could
             * result in a truncated JSON document.
             */
            maxOutputTokens,
          },
        }),
      }
    );

    const data = await response.json();

    console.log(
      "Gemini HTTP status:",
      response.status
    );

    /*
     * API-level error
     */
    if (!response.ok) {
      console.error(
        "Gemini API error:",
        JSON.stringify(data, null, 2)
      );

      throw new Error(
        data?.error?.message ||
          `Gemini API returned HTTP ${response.status}`
      );
    }

    /*
     * Candidate validation
     */
    const candidate = data?.candidates?.[0];

    if (!candidate) {
      console.error(
        "Gemini returned no candidate:",
        JSON.stringify(data, null, 2)
      );

      throw new Error(
        "Gemini did not return a response candidate."
      );
    }

    /*
     * IMPORTANT:
     * Check why Gemini stopped generating.
     */
    const finishReason = candidate.finishReason;

    console.log(
      "Gemini finish reason:",
      finishReason
    );

    /*
     * MAX_TOKENS means the generated response may be
     * incomplete. Don't try to JSON.parse incomplete data.
     */
    if (finishReason === "MAX_TOKENS") {
      const error = new Error(
        "Gemini response was truncated because it reached the token limit."
      );

      error.code = "MAX_TOKENS";

      throw error;
    }

    /*
     * Other generation failures.
     */
    if (
      finishReason &&
      !["STOP"].includes(finishReason)
    ) {
      console.error(
        "Gemini stopped unexpectedly:",
        finishReason
      );

      throw new Error(
        `Gemini generation stopped unexpectedly: ${finishReason}`
      );
    }

    /*
     * Extract response text.
     */
    const rawText =
      candidate?.content?.parts
        ?.map((part) => part?.text || "")
        .join("")
        .trim();

    if (!rawText) {
      console.error(
        "Gemini returned no text:",
        JSON.stringify(data, null, 2)
      );

      throw new Error(
        "Gemini returned an empty response."
      );
    }

    console.log(
      "Gemini response length:",
      rawText.length
    );

    /*
     * Parse the structured JSON.
     */
    return parseGeminiJson(rawText);

  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error(
        "Gemini analysis timed out. Please try again."
      );
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
};

/*
|--------------------------------------------------------------------------
| Main Analyzer
|--------------------------------------------------------------------------
*/

export const analyzeWithGemini = async (
  resumeText,
  jobDescription
) => {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is missing from environment variables."
    );
  }

  if (!resumeText?.trim()) {
    throw new Error(
      "Resume text is empty."
    );
  }

  if (!jobDescription?.trim()) {
    throw new Error(
      "Job description is empty."
    );
  }

  /*
   * Protect Gemini from unnecessarily huge inputs.
   */
  const cleanedResume = resumeText
    .trim()
    .slice(0, 30000);

  const cleanedJobDescription = jobDescription
    .trim()
    .slice(0, 30000);

  console.log(
    "Starting Gemini resume analysis..."
  );

  /*
   * First attempt.
   */
  try {
    const result = await callGemini(
      apiKey,
      cleanedResume,
      cleanedJobDescription,
      4096
    );

    const normalized = normalizeReport(result);

    console.log(
      "Gemini analysis completed successfully."
    );

    return normalized;

  } catch (error) {
    console.error(
      "First Gemini attempt failed:",
      error.message
    );

    /*
     * If the first response was truncated, retry with
     * a larger output budget.
     */
    if (error.code === "MAX_TOKENS") {
      console.log(
        "Retrying Gemini with larger output token limit..."
      );

      try {
        const retryResult = await callGemini(
          apiKey,
          cleanedResume,
          cleanedJobDescription,
          8192
        );

        const normalized =
          normalizeReport(retryResult);

        console.log(
          "Gemini retry completed successfully."
        );

        return normalized;

      } catch (retryError) {
        console.error(
          "Gemini retry failed:",
          retryError.message
        );

        throw new Error(
          `Gemini analysis failed after retry: ${retryError.message}`
        );
      }
    }

    /*
     * Don't hide other Gemini errors.
     */
    throw error;
  }
};
