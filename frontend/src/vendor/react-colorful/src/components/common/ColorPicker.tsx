import React from "react";

import { Hue } from "./Hue";
import { Saturation } from "./Saturation";

import { ColorModel, ColorPickerBaseProps, AnyColor } from "../../types";
import { useColorManipulation } from "../../hooks/useColorManipulation";
import { formatClassName } from "../../utils/format";

interface Props<T extends AnyColor> extends Partial<ColorPickerBaseProps<T>> {
  colorModel: ColorModel<T>;
}

export const ColorPicker = <T extends AnyColor>({
  className,
  colorModel,
  color = colorModel.defaultColor,
  onChange,
  onChangeEnd,
  ...rest
}: Props<T>): React.ReactElement => {
  const [hsva, updateHsva, commitChange] = useColorManipulation<T>(
    colorModel,
    color,
    onChange,
    onChangeEnd
  );

  const nodeClassName = formatClassName(["react-colorful", className]);

  return (
    <div {...rest} className={nodeClassName}>
      <Saturation hsva={hsva} onChange={updateHsva} onChangeEnd={commitChange} />
      <Hue
        hue={hsva.h}
        onChange={updateHsva}
        onChangeEnd={commitChange}
        className="react-colorful__last-control"
      />
    </div>
  );
};
