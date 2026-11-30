import { useEffect, useState } from "react";
import { getModelInfo } from "../api";

/** The model description from /v1/model (null until loaded, or if the API is unreachable). */
export default function useModelInfo() {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let live = true;
    getModelInfo().then((data) => { if (live) setInfo(data); });
    return () => { live = false; };
  }, []);
  return info;
}
