import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { CreatorMediaCarouselEditor } from "./CreatorMediaCarouselEditor";
function Harness() {
 const [files,setFiles]=useState<Blob[]>([new Blob(["one"],{type:"image/png"}),new Blob(["two"],{type:"image/jpeg"})]);
 const [ratios,setRatios]=useState<any>(["original","original"]),[cover,setCover]=useState(0);
 const [points,setPoints]=useState([{x:50,y:50},{x:50,y:50}]),[zooms,setZooms]=useState([1,1]);
 return <CreatorMediaCarouselEditor files={files} onFilesChange={setFiles} coverIndex={cover} onCoverIndexChange={setCover} frameRatios={ratios} onFrameRatiosChange={setRatios} focalPoints={points} onFocalPointsChange={setPoints} zooms={zooms} onZoomsChange={setZooms}/>;
}
describe("CreatorMediaCarouselEditor",()=>{
 it("reorders, duplicates, removes and chooses a cover slide",async()=>{
  vi.stubGlobal("URL",{...URL,createObjectURL:vi.fn((blob:Blob)=>"blob-"+blob.size),revokeObjectURL:vi.fn()});
  render(<Harness/>);
  fireEvent.click(screen.getByRole("button",{name:"Select slide 2"}));
  fireEvent.click(screen.getByRole("button",{name:"Move slide left"}));
  await waitFor(()=>expect(screen.getByText("1/2")).toBeTruthy());
  fireEvent.click(screen.getByRole("button",{name:"Duplicate slide"}));
  await waitFor(()=>expect(screen.getByText("2/3")).toBeTruthy());
  fireEvent.click(screen.getByRole("button",{name:"Set post cover"}));
  await waitFor(()=>expect(screen.getAllByText("COVER").length).toBe(1));
  fireEvent.click(screen.getByRole("button",{name:"Remove slide"}));
  expect(screen.getByText((_, element) => element?.textContent?.replace(/\\s/g, "") === "2/2")).toBeTruthy();
  expect(screen.getByText(/Carousel editor · 2 slides/)).toBeTruthy();
 });
});