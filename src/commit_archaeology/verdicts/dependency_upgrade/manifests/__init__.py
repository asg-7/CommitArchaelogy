from __future__ import annotations
import json
import re
import tomllib
from typing import Dict, Any, Optional

def parse_package_json(content: str) -> Dict[str, str]:
    try:
        data = json.loads(content)
        deps = {}
        for key in ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]:
            if key in data and isinstance(data[key], dict):
                deps.update(data[key])
        return deps
    except Exception:
        return {}

def parse_pyproject_toml(content: str) -> Dict[str, str]:
    try:
        data = tomllib.loads(content)
        deps = {}
        # PEP 621 project.dependencies
        if "project" in data and "dependencies" in data["project"]:
            for dep in data["project"]["dependencies"]:
                # simple split on version specifiers
                match = re.split(r'[<>=!~;\s]+', dep.strip())
                if match and match[0]:
                    deps[match[0]] = dep
        # Poetry / tool.poetry
        if "tool" in data and "poetry" in data["tool"]:
            poetry = data["tool"]["poetry"]
            for key in ["dependencies", "dev-dependencies"]:
                if key in poetry and isinstance(poetry[key], dict):
                    for pkg, ver in poetry[key].items():
                        if pkg != "python":
                            deps[pkg] = str(ver)
        return deps
    except Exception:
        return {}

def parse_requirements_txt(content: str) -> Dict[str, str]:
    deps = {}
    for line in content.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or line.startswith("-r") or line.startswith("--"):
            continue
        # handle git URLs or markers
        if "git+" in line:
            continue
        # clean line
        parts = re.split(r'[<>=!~;\s]+', line)
        if parts and parts[0]:
            deps[parts[0]] = line
    return deps

def parse_go_mod(content: str) -> Dict[str, str]:
    deps = {}
    in_require = False
    for line in content.splitlines():
        line = line.strip()
        if line.startswith("require ("):
            in_require = True
            continue
        if in_require and line == ")":
            in_require = False
            continue
        if in_require:
            parts = line.split()
            if len(parts) >= 2:
                deps[parts[0]] = parts[1]
        elif line.startswith("require "):
            parts = line.split()
            if len(parts) >= 3:
                deps[parts[1]] = parts[2]
            elif len(parts) == 2:
                # single-line require format: require github.com/pkg/errors v0.9.1
                # wait, require pkg v1.0.0 has 3 parts including "require"
                pass
    return deps

def parse_cargo_toml(content: str) -> Dict[str, str]:
    try:
        data = tomllib.loads(content)
        deps = {}
        for key in ["dependencies", "dev-dependencies", "build-dependencies"]:
            if key in data and isinstance(data[key], dict):
                for pkg, val in data[key].items():
                    if isinstance(val, str):
                        deps[pkg] = val
                    elif isinstance(val, dict) and "version" in val:
                        deps[pkg] = str(val["version"])
                    else:
                        deps[pkg] = "*"
        return deps
    except Exception:
        return {}

def parse_pom_xml(content: str) -> Dict[str, str]:
    deps = {}
    # simple regex parser for pom.xml <dependency> blocks
    dep_blocks = re.findall(r'<dependency>(.*?)</dependency>', content, re.DOTALL)
    for block in dep_blocks:
        g_id = re.search(r'<groupId>(.*?)</groupId>', block)
        a_id = re.search(r'<artifactId>(.*?)</artifactId>', block)
        ver = re.search(r'<version>(.*?)</version>', block)
        if g_id and a_id:
            key = f"{g_id.group(1).strip()}:{a_id.group(1).strip()}"
            deps[key] = ver.group(1).strip() if ver else "unknown"
    return deps

def parse_build_gradle(content: str) -> Dict[str, str]:
    deps = {}
    # implementation 'group:name:version' or implementation("group:name:version")
    matches = re.findall(r'(?:implementation|api|compileOnly|runtimeOnly|classpath)\s*[\(\"\']([^\"\']+)[\"\']', content)
    for m in matches:
        parts = m.split(':')
        if len(parts) >= 2:
            key = f"{parts[0]}:{parts[1]}"
            deps[key] = parts[2] if len(parts) > 2 else "unknown"
        else:
            deps[m] = "unknown"
    return deps

def parse_lockfile(filename: str, content: str) -> Dict[str, str]:
    # Version confirm only for lockfiles (package-lock.json, poetry.lock, Cargo.lock, go.sum, etc.)
    if "package-lock.json" in filename or filename.endswith(".json"):
        return parse_package_json(content)
    elif "Cargo.lock" in filename:
        deps = {}
        name = None
        for line in content.splitlines():
            line = line.strip()
            if line.startswith('name = '):
                name = line.split('=')[1].strip().strip('"')
            elif line.startswith('version = ') and name:
                deps[name] = line.split('=')[1].strip().strip('"')
                name = None
        return deps
    elif "poetry.lock" in filename:
        return parse_pyproject_toml(content)
    return {}
