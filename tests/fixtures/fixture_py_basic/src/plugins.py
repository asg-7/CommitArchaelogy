"""Dynamic plugin loader used to test unresolved importlib edges."""
import importlib


def load_plugin(module_name: str):
    """Load plugin dynamically by module name."""
    return importlib.import_module(module_name)
