from .routes import create_app
from media_core.platform_downloads import PublicPlatformDownloader


app = create_app(platform_inspector=PublicPlatformDownloader())
