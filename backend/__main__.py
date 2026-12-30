import argparse
import logging

import uvicorn

from .app import MonitorServer, create_app
from .config import load_config


def main(argv=None):
    parser = argparse.ArgumentParser(description='IterLens dashboard for local and SSH log sources')
    parser.add_argument('--config', default='config.yaml')
    parser.add_argument('--host', default='localhost')
    parser.add_argument('--port', type=int, default=8765)
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(name)s: %(message)s')
    app = create_app(load_config(args.config), config_file=args.config)
    MonitorServer(uvicorn.Config(app, host=args.host, port=args.port, timeout_graceful_shutdown=5)).run()


if __name__ == '__main__':
    main()
