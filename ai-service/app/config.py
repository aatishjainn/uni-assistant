from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file="../.env", extra="ignore")

    ollama_base_url: str = "http://localhost:11434"
    ollama_chat_model: str = "qwen2.5:3b"
    ollama_classify_model: str = ""  # optional; empty = use ollama_chat_model
    ollama_agent_model: str = ""     # optional; empty = use ollama_chat_model
    ollama_embed_model: str = "nomic-embed-text"
    ollama_num_ctx: int = 8192       # avoids silent truncation of <data> and agent observations
    ollama_temperature: float = 0.3
    ollama_keep_alive: str = "15m"
    ollama_timeout_seconds: float = 120.0
    embed_dimensions: int = 768      # must match vector(768) in the DB schema
    ai_service_token: str = ""       # shared secret: only Express may call us
    max_message_chars: int = 4000
    max_history_messages: int = 20


settings = Settings()
