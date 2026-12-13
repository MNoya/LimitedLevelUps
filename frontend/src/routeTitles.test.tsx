import { describe, expect, it } from "vitest";
import { isValidElement } from "react";
import { createRoutesFromChildren, Navigate, type RouteObject } from "react-router-dom";
import { appRoutes } from "./App";
import { resolvePageTitle } from "./components/DocumentTitle";
import { SITE_NAME } from "./data/constants";

const MISSING_TITLE_HINT =
  "Give these pages a tab title in resolvePageTitle. Keep it to two or three words, since the browser tab cuts off longer titles";

const UNTITLED_PATHS = new Set(["/", "*", "/banner"]);

describe("page titles", () => {
  it("names every routed page in the tab title", () => {
    const pages = titledRoutePaths(createRoutesFromChildren(appRoutes()));

    const untitled = pages.filter(
      (path) => resolvePageTitle(samplePathSegments(path), undefined, new Set(), []) === SITE_NAME,
    );

    expect(untitled, MISSING_TITLE_HINT).toEqual([]);
  });
});

const titledRoutePaths = (routes: RouteObject[]): string[] => {
  const paths: string[] = [];
  for (const route of routes) {
    if (route.children) {
      paths.push(...titledRoutePaths(route.children));
    }
    const redirects = isValidElement(route.element) && route.element.type === Navigate;
    if (route.path && !redirects && !UNTITLED_PATHS.has(route.path)) {
      paths.push(route.path);
    }
  }
  return paths;
};

const samplePathSegments = (path: string): string[] => {
  const segments: string[] = [];
  for (const segment of path.split("/")) {
    if (!segment) {
      continue;
    }
    segments.push(segment.startsWith(":") ? "sample" : segment);
  }
  return segments;
};
