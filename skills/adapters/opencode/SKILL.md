# OpenCode Adapter Guidance

Treat OpenCode as an executor behind a runtime-neutral capability profile. Configure endpoint, model, authentication, and permissions outside Git. Validate workspace access, shell/tool behavior, timeouts, cancellation, and artifact capture. Record actual profile and runtime session per attempt.

The first verified path uses OpenCode through a local 9Router OpenAI-compatible endpoint. Endpoint and model identifiers remain environment configuration, not framework constants. Never commit credentials. Fallback only to a profile satisfying the same hard constraints.